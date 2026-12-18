import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { Server as SocketIOServer } from 'socket.io';
import { extractClientIp, lookupGeoForRequest } from './server/geo.ts';
import {
  INTEREST_RELAX_MS,
  MatchmakingEngine,
  isValidGender,
  isValidWantGender,
  sanitizeGeoForPartner,
  sanitizeInterests,
} from './server/matching.ts';
import {
  BLOCKED_WARNING_MESSAGE,
  moderateText,
  sanitizeMessageText,
} from './server/moderation.ts';
import { storage } from './server/storage.ts';
import {
  ALLOWED_REACTIONS,
  type GeoInfo,
  type ReactionEmoji,
  type ReportMessageEvidence,
  type ReportReason,
} from './server/types.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral fallback secret for signing admin bearer tokens if SESSION_SECRET is unset
const TOKEN_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

const server = http.createServer(app);

const allowedOrigins = process.env.CORS_ORIGIN?.trim()
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
  : undefined;

const io = new SocketIOServer(server, {
  cors: allowedOrigins
    ? { origin: allowedOrigins, methods: ['GET', 'POST'] }
    : undefined,
  pingInterval: 20000,
  pingTimeout: 20000,
});

const matchmaking = new MatchmakingEngine();

// ---- Admin Bearer Token Helpers ----

function signAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const token = header.slice(7).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  next();
}

// ---- Health & Admin API Routes ----

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/stats', (_req, res) => {
  res.json({
    online: matchmaking.getStats(0, 0).onlineUsers,
  });
});

app.get('/api/admin/status', (_req, res) => {
  res.json({
    configured: storage.hasConfiguredAdminSecret(),
    usingEnvPassword: storage.isUsingEnvAdminPassword(),
  });
});

app.post('/api/admin/claim', (req, res) => {
  if (storage.hasConfiguredAdminSecret()) {
    res.status(403).json({ error: 'Admin password is already configured.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    return;
  }
  const ok = storage.claimAdminPassword(password);
  if (!ok) {
    res.status(403).json({ error: 'Admin password could not be claimed.' });
    return;
  }
  res.json({ token: signAdminToken() });
});

app.post('/api/admin/login', (req, res) => {
  if (!storage.hasConfiguredAdminSecret()) {
    res.status(400).json({ error: 'Admin password has not been configured yet.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password || !storage.verifyAdminPassword(password)) {
    res.status(401).json({ error: 'Incorrect admin password.' });
    return;
  }
  res.json({ token: signAdminToken() });
});

app.get('/api/admin/dashboard', requireAdminAuth, (_req, res) => {
  const reports = storage.getReports();
  const bans = storage.getActiveBans();
  const badWords = storage.getBadWords();
  const openReports = reports.filter((r) => r.status === 'open').length;
  const stats = matchmaking.getStats(openReports, bans.length);
  res.json({ stats, reports, bans, badWords });
});

app.post('/api/admin/bans', requireAdminAuth, (req, res) => {
  const ip = typeof req.body?.ip === 'string' ? req.body.ip.trim() : undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : undefined;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim()
      : 'Banned by moderator.';
  const rawMinutes = req.body?.durationMinutes;
  const durationMinutes =
    rawMinutes === null || rawMinutes === undefined || rawMinutes === ''
      ? null
      : Math.max(1, Math.min(525600, Number(rawMinutes) || 60));

  if (!ip && !deviceId) {
    res.status(400).json({ error: 'Provide an IP address or session ID to ban.' });
    return;
  }

  const ban = storage.createBan({
    ip,
    deviceId,
    reason,
    durationMinutes,
    createdBy: 'admin',
  });

  // Immediately disconnect any active matching sockets for this IP/deviceId
  for (const [, sock] of io.sockets.sockets) {
    const meta = socketMeta.get(sock.id);
    if (!meta) continue;
    if ((ip && meta.ip === ip) || (deviceId && meta.deviceId === deviceId)) {
      const closed = matchmaking.closeRoomBySocket(sock.id);
      if (closed) {
        io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'disconnected' });
      }
      matchmaking.dequeue(sock.id);
      sock.emit('banned', {
        reason: ban.reason,
        expiresAt: ban.expiresAt,
        permanent: ban.expiresAt === null,
      });
    }
  }

  res.json({ ban });
});

app.delete('/api/admin/bans/:id', requireAdminAuth, (req, res) => {
  const removed = storage.removeBan(String(req.params.id));
  if (!removed) {
    res.status(404).json({ error: 'Ban not found.' });
    return;
  }
  res.json({ ok: true });
});

app.patch('/api/admin/reports/:id', requireAdminAuth, (req, res) => {
  const status = req.body?.status;
  if (status !== 'open' && status !== 'resolved' && status !== 'dismissed') {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const updated = storage.updateReportStatus(String(req.params.id), status);
  if (!updated) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  res.json({ report: updated });
});

app.post('/api/admin/wordlist', requireAdminAuth, (req, res) => {
  const rawWords = Array.isArray(req.body?.words)
    ? req.body.words
    : typeof req.body?.word === 'string'
      ? req.body.word.split(',')
      : [];
  const cleanWords = rawWords
    .filter((w: unknown): w is string => typeof w === 'string')
    .map((w: string) => w.trim())
    .filter((w: string) => w.length >= 2 && w.length <= 64);

  if (cleanWords.length === 0) {
    res.status(400).json({ error: 'Enter at least one valid word (min 2 chars).' });
    return;
  }

  const badWords = storage.addBadWords(cleanWords);
  res.json({ badWords });
});

app.delete('/api/admin/wordlist', requireAdminAuth, (req, res) => {
  const word = typeof req.body?.word === 'string' ? req.body.word : '';
  if (!word.trim()) {
    res.status(400).json({ error: 'Word is required.' });
    return;
  }
  const badWords = storage.removeBadWord(word);
  res.json({ badWords });
});

// ---- Socket.IO Real-Time Matching & Chat ----

interface SocketSessionMeta {
  ip: string;
  deviceId: string;
  tabId: string;
  geo: GeoInfo;
  typingTimer?: ReturnType<typeof setTimeout>;
}

const socketMeta = new Map<string, SocketSessionMeta>();

function emitMatchResult(
  room: ReturnType<MatchmakingEngine['findMatchFor']> extends infer R
    ? R extends { room: infer Room }
      ? Room
      : never
    : never,
  sharedInterests: string[]
) {
  const [p1, p2] = room.participants;

  io.to(p1.socketId).emit('chat:matched', {
    roomId: room.id,
    partner: {
      countryCode: sanitizeGeoForPartner(p2.geo).countryCode,
      countryName: sanitizeGeoForPartner(p2.geo).countryName,
      gender: p2.gender,
    },
    sharedInterests,
  });

  io.to(p2.socketId).emit('chat:matched', {
    roomId: room.id,
    partner: {
      countryCode: sanitizeGeoForPartner(p1.geo).countryCode,
      countryName: sanitizeGeoForPartner(p1.geo).countryName,
      gender: p1.gender,
    },
    sharedInterests,
  });
}

// Periodic queue sweep every 1s to match users whose 12s interest filter relaxed
setInterval(() => {
  const matches = matchmaking.sweepQueue();
  for (const { room, sharedInterests } of matches) {
    emitMatchResult(room, sharedInterests);
  }
}, 1000);

io.on('connection', (socket) => {
  const ip = extractClientIp(socket.request);
  const auth = socket.handshake.auth as { deviceId?: unknown; tabId?: unknown } | undefined;

  const deviceId =
    typeof auth?.deviceId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(auth.deviceId)
      ? auth.deviceId
      : `dev_${crypto.randomUUID()}`;

  const tabId =
    typeof auth?.tabId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(auth.tabId)
      ? auth.tabId
      : `tab_${crypto.randomUUID()}`;

  const geoPromise = lookupGeoForRequest(socket.request, ip);
  socketMeta.set(socket.id, {
    ip,
    deviceId,
    tabId,
    geo: { countryCode: 'XX', countryName: 'Unknown' },
  });
  matchmaking.registerOnline(socket.id);
  io.emit('stats:online', { count: matchmaking.getStats(0, 0).onlineUsers });

  // Check active ban immediately upon connecting
  const activeBan = storage.findActiveBan(ip, deviceId);
  if (activeBan) {
    socket.emit('banned', {
      reason: activeBan.reason,
      expiresAt: activeBan.expiresAt,
      permanent: activeBan.expiresAt === null,
    });
  }

  function ensureNotBanned(): boolean {
    const meta = socketMeta.get(socket.id);
    if (!meta) return false;
    const ban = storage.findActiveBan(meta.ip, meta.deviceId);
    if (ban) {
      socket.emit('banned', {
        reason: ban.reason,
        expiresAt: ban.expiresAt,
        permanent: ban.expiresAt === null,
      });
      return false;
    }
    return true;
  }

  socket.on('queue:join', async (payload: unknown) => {
    if (!ensureNotBanned()) return;
    const meta = socketMeta.get(socket.id);
    if (!meta) return;

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      gender?: unknown;
      wantGender?: unknown;
      interests?: unknown;
      agreed18?: unknown;
    };

    if (data.agreed18 !== true) {
      socket.emit('queue:error', { message: 'You must confirm you are 18+ and agree to the rules.' });
      return;
    }

    if (!isValidGender(data.gender) || !isValidWantGender(data.wantGender)) {
      socket.emit('queue:error', { message: 'Please select your gender and chat preference.' });
      return;
    }

    const interests = sanitizeInterests(data.interests);

    meta.geo = await geoPromise;
    if (!socket.connected) return;

    // Leave any lingering room first
    const closed = matchmaking.closeRoomBySocket(socket.id);
    if (closed) {
      io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'left' });
    }

    matchmaking.enqueue({
      socketId: socket.id,
      deviceId: meta.deviceId,
      tabId: meta.tabId,
      ip: meta.ip,
      geo: meta.geo,
      gender: data.gender,
      wantGender: data.wantGender,
      interests,
    });

    const match = matchmaking.findMatchFor(socket.id);
    if (match) {
      emitMatchResult(match.room, match.sharedInterests);
    } else {
      socket.emit('queue:waiting', {
        position: matchmaking.getQueuePosition(socket.id),
        relaxedAfterMs: INTEREST_RELAX_MS,
      });
    }
  });

  socket.on('queue:leave', () => {
    const meta = socketMeta.get(socket.id);
    if (meta?.typingTimer) {
      clearTimeout(meta.typingTimer);
      meta.typingTimer = undefined;
    }

    matchmaking.dequeue(socket.id);
    const closed = matchmaking.closeRoomBySocket(socket.id);
    if (closed) {
      io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'left' });
    }
  });

  socket.on('chat:next', (payload: unknown) => {
    if (!ensureNotBanned()) return;
    const meta = socketMeta.get(socket.id);
    if (!meta) return;

    const rate = matchmaking.checkNextRateLimit(`${meta.ip}:${meta.deviceId}`);
    if (!rate.allowed) {
      socket.emit('chat:rate_limited', {
        action: 'next',
        message: 'Slow down—you are switching chats too quickly. Wait a few seconds.',
        retryAfterMs: rate.retryAfterMs,
      });
      return;
    }

    if (meta.typingTimer) {
      clearTimeout(meta.typingTimer);
      meta.typingTimer = undefined;
    }

    const closed = matchmaking.closeRoomBySocket(socket.id);
    if (closed) {
      io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'next' });
    }

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      gender?: unknown;
      wantGender?: unknown;
      interests?: unknown;
    };

    if (!isValidGender(data.gender) || !isValidWantGender(data.wantGender)) {
      socket.emit('queue:error', { message: 'Invalid chat preferences.' });
      return;
    }

    const interests = sanitizeInterests(data.interests);
    matchmaking.enqueue({
      socketId: socket.id,
      deviceId: meta.deviceId,
      tabId: meta.tabId,
      ip: meta.ip,
      geo: meta.geo,
      gender: data.gender,
      wantGender: data.wantGender,
      interests,
    });

    const match = matchmaking.findMatchFor(socket.id);
    if (match) {
      emitMatchResult(match.room, match.sharedInterests);
    } else {
      socket.emit('queue:waiting', {
        position: matchmaking.getQueuePosition(socket.id),
        relaxedAfterMs: INTEREST_RELAX_MS,
      });
    }
  });

  socket.on('chat:typing', (payload: unknown) => {
    const meta = socketMeta.get(socket.id);
    const room = matchmaking.getRoomBySocket(socket.id);
    if (!meta || !room) return;
    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (!partner) return;

    const isTyping = Boolean((payload as { isTyping?: unknown } | undefined)?.isTyping);
    if (meta.typingTimer) {
      clearTimeout(meta.typingTimer);
      meta.typingTimer = undefined;
    }

    io.to(partner.socketId).emit('chat:partner_typing', { isTyping });

    if (isTyping) {
      meta.typingTimer = setTimeout(() => {
        const currentRoom = matchmaking.getRoomBySocket(socket.id);
        if (currentRoom) {
          const currentPartner = matchmaking.getPartnerInRoom(currentRoom, socket.id);
          if (currentPartner) {
            io.to(currentPartner.socketId).emit('chat:partner_typing', { isTyping: false });
          }
        }
      }, 3200);
    }
  });

  socket.on('chat:message', (payload: unknown) => {
    if (!ensureNotBanned()) return;
    const meta = socketMeta.get(socket.id);
    if (!meta) return;

    const room = matchmaking.getRoomBySocket(socket.id);
    if (!room) {
      socket.emit('chat:error', { message: 'You are not in an active chat.' });
      return;
    }

    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (!partner) return;

    const rate = matchmaking.checkMessageRateLimit(`${meta.ip}:${meta.tabId}`);
    if (!rate.allowed) {
      socket.emit('chat:rate_limited', {
        action: 'message',
        message: 'Too many messages—please wait a moment before sending again.',
        retryAfterMs: rate.retryAfterMs,
      });
      return;
    }

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      roomId?: unknown;
      clientMsgId?: unknown;
      text?: unknown;
      replyTo?: {
        id?: unknown;
        text?: unknown;
        sender?: unknown;
      };
    };

    if (data.roomId !== room.id) return;

    // 1. Moderate main message text
    const textCheck = moderateText(data.text, 500);
    if (!textCheck.allowed) {
      if (textCheck.reason === 'empty') return;
      if (textCheck.reason === 'length') {
        socket.emit('chat:error', { message: 'Message cannot exceed 500 characters.' });
        return;
      }

      const { strikes, banTriggered } = storage.recordStrike(meta.ip, meta.deviceId);
      socket.emit('chat:blocked', {
        clientMsgId: typeof data.clientMsgId === 'string' ? data.clientMsgId : undefined,
        message: BLOCKED_WARNING_MESSAGE,
        strikes,
        maxStrikes: 3,
      });

      if (banTriggered) {
        const closed = matchmaking.closeRoomBySocket(socket.id);
        if (closed) {
          io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'disconnected' });
        }
        socket.emit('banned', {
          reason: banTriggered.reason,
          expiresAt: banTriggered.expiresAt,
          permanent: banTriggered.expiresAt === null,
        });
      }
      return;
    }

    // 2. Moderate reply quote text through the exact same filters
    let cleanReply:
      | {
          id: string;
          text: string;
          sender: 'me' | 'stranger';
        }
      | undefined;

    if (data.replyTo && typeof data.replyTo.text === 'string' && data.replyTo.text.trim()) {
      const replyCheck = moderateText(data.replyTo.text, 200);
      if (!replyCheck.allowed && replyCheck.reason !== 'empty') {
        const { strikes, banTriggered } = storage.recordStrike(meta.ip, meta.deviceId);
        socket.emit('chat:blocked', {
          clientMsgId: typeof data.clientMsgId === 'string' ? data.clientMsgId : undefined,
          message: BLOCKED_WARNING_MESSAGE,
          strikes,
          maxStrikes: 3,
        });
        if (banTriggered) {
          const closed = matchmaking.closeRoomBySocket(socket.id);
          if (closed) {
            io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'disconnected' });
          }
          socket.emit('banned', {
            reason: banTriggered.reason,
            expiresAt: banTriggered.expiresAt,
            permanent: banTriggered.expiresAt === null,
          });
        }
        return;
      }

      cleanReply = {
        id: sanitizeMessageText(data.replyTo.id, 64) || crypto.randomUUID(),
        text: replyCheck.sanitizedText,
        sender: data.replyTo.sender === 'me' ? 'stranger' : 'me',
      };
    }

    // Stop typing indicator when message is sent
    if (meta.typingTimer) {
      clearTimeout(meta.typingTimer);
      meta.typingTimer = undefined;
    }
    io.to(partner.socketId).emit('chat:partner_typing', { isTyping: false });

    const messageId = crypto.randomUUID();
    const timestamp = Date.now();

    // Ephemeral in-memory ring buffer (last 20 msgs only, cleared when room ends)
    matchmaking.appendRoomMessage(room.id, {
      id: messageId,
      senderSocketId: socket.id,
      senderSessionId: meta.deviceId,
      text: textCheck.sanitizedText,
      timestamp,
      replyTo: cleanReply
        ? {
            id: cleanReply.id,
            text: cleanReply.text,
            senderSocketId: socket.id,
          }
        : undefined,
    });

    // Acknowledge "sent" to sender
    socket.emit('chat:message:ack', {
      clientMsgId: typeof data.clientMsgId === 'string' ? data.clientMsgId : messageId,
      id: messageId,
      status: 'sent',
      timestamp,
    });

    // Deliver sanitized message to partner (invert reply sender perspective for partner)
    io.to(partner.socketId).emit('chat:message', {
      id: messageId,
      roomId: room.id,
      text: textCheck.sanitizedText,
      timestamp,
      sender: 'stranger',
      replyTo: cleanReply,
    });
  });

  socket.on('chat:delivered', (payload: unknown) => {
    const room = matchmaking.getRoomBySocket(socket.id);
    if (!room) return;
    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (!partner) return;

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      roomId?: unknown;
      messageId?: unknown;
    };
    if (data.roomId !== room.id || typeof data.messageId !== 'string') return;

    io.to(partner.socketId).emit('chat:status', {
      roomId: room.id,
      messageId: data.messageId,
      status: 'delivered',
    });
  });

  socket.on('chat:seen', (payload: unknown) => {
    const room = matchmaking.getRoomBySocket(socket.id);
    if (!room) return;
    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (!partner) return;

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      roomId?: unknown;
      messageIds?: unknown;
    };
    if (data.roomId !== room.id || !Array.isArray(data.messageIds)) return;

    const validIds = data.messageIds
      .filter((id): id is string => typeof id === 'string' && id.length <= 64)
      .slice(0, 50);

    for (const messageId of validIds) {
      io.to(partner.socketId).emit('chat:status', {
        roomId: room.id,
        messageId,
        status: 'seen',
      });
    }
  });

  socket.on('chat:reaction', (payload: unknown) => {
    const meta = socketMeta.get(socket.id);
    const room = matchmaking.getRoomBySocket(socket.id);
    if (!meta || !room) return;
    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (!partner) return;

    const rate = matchmaking.checkReactionRateLimit(`${meta.ip}:${meta.tabId}`);
    if (!rate.allowed) {
      socket.emit('chat:rate_limited', {
        action: 'reaction',
        message: 'Too many reactions — wait a moment.',
        retryAfterMs: rate.retryAfterMs,
      });
      return;
    }

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      roomId?: unknown;
      messageId?: unknown;
      emoji?: unknown;
    };

    if (data.roomId !== room.id || typeof data.messageId !== 'string') return;
    if (
      typeof data.emoji !== 'string' ||
      !ALLOWED_REACTIONS.includes(data.emoji as ReactionEmoji)
    ) {
      return;
    }

    const result = matchmaking.toggleReaction(
      room.id,
      socket.id,
      data.messageId,
      data.emoji as ReactionEmoji
    );
    if (!result) return;

    socket.emit('chat:reaction_update', {
      roomId: room.id,
      messageId: data.messageId,
      actor: 'me',
      emoji: result.applied,
    });

    io.to(partner.socketId).emit('chat:reaction_update', {
      roomId: room.id,
      messageId: data.messageId,
      actor: 'stranger',
      emoji: result.applied,
    });
  });

  socket.on('chat:block', (payload: unknown) => {
    const room = matchmaking.getRoomBySocket(socket.id);
    if (!room) return;
    const data = (payload && typeof payload === 'object' ? payload : {}) as { roomId?: unknown };
    if (data.roomId !== room.id) return;

    const self = matchmaking.getSelfInRoom(room, socket.id);
    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (self && partner) {
      matchmaking.blockPair(
        { tabId: self.tabId, deviceId: self.deviceId },
        { tabId: partner.tabId, deviceId: partner.deviceId }
      );
    }

    const closed = matchmaking.closeRoomBySocket(socket.id);
    if (closed) {
      io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'ended' });
    }
  });

  socket.on('chat:report', (payload: unknown) => {
    const room = matchmaking.getRoomBySocket(socket.id);
    if (!room) return;

    const data = (payload && typeof payload === 'object' ? payload : {}) as {
      roomId?: unknown;
      reason?: unknown;
    };
    if (data.roomId !== room.id) return;

    const validReasons: ReportReason[] = ['abuse', 'spam', 'sexual', 'other'];
    const reason: ReportReason = validReasons.includes(data.reason as ReportReason)
      ? (data.reason as ReportReason)
      : 'other';

    const self = matchmaking.getSelfInRoom(room, socket.id);
    const partner = matchmaking.getPartnerInRoom(room, socket.id);
    if (!self || !partner) return;

    const evidence: ReportMessageEvidence[] = room.recentMessages.map((msg) => ({
      id: msg.id,
      senderRole: msg.senderSocketId === self.socketId ? 'reporter' : 'reported',
      text: msg.text,
      timestamp: msg.timestamp,
      replyToText: msg.replyTo?.text,
    }));

    storage.addReport({
      reason,
      reporterIp: self.ip,
      reporterDeviceId: self.deviceId,
      reportedIp: partner.ip,
      reportedDeviceId: partner.deviceId,
      reportedCountry: partner.geo.countryName,
      reportedGender: partner.gender,
      messages: evidence,
    });

    // Block this pair from ever matching again in the session and auto-disconnect
    matchmaking.blockPair(
      { tabId: self.tabId, deviceId: self.deviceId },
      { tabId: partner.tabId, deviceId: partner.deviceId }
    );

    const closed = matchmaking.closeRoomBySocket(socket.id);
    if (closed) {
      io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'ended' });
    }

    socket.emit('chat:report_submitted', { ok: true });
  });

  socket.on('disconnect', () => {
    const meta = socketMeta.get(socket.id);
    if (meta?.typingTimer) {
      clearTimeout(meta.typingTimer);
    }

    const closed = matchmaking.closeRoomBySocket(socket.id);
    if (closed) {
      io.to(closed.partner.socketId).emit('chat:partner_left', { reason: 'disconnected' });
    }

    matchmaking.unregisterOnline(socket.id);
    socketMeta.delete(socket.id);
    io.emit('stats:online', { count: matchmaking.getStats(0, 0).onlineUsers });
  });
});

// ---- Vite Dev Middleware / Production Static Serving ----

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Strandom server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Strandom server:', err);
  process.exit(1);
});
