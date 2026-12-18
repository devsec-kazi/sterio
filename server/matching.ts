import crypto from 'crypto';
import type {
  ActiveRoom,
  ChatMessage,
  Gender,
  GeoInfo,
  LiveStats,
  QueueUser,
  RoomParticipant,
  WantGender,
} from './types.ts';

/**
 * In-memory matchmaking queue, active room store, session blocklists, and
 * sliding-window rate limiters.
 *
 * Designed behind clean class boundaries so each store can be backed by Redis
 * (ZSET / HASH / SET) without changing Socket.IO event handlers.
 */

export const INTEREST_RELAX_MS = 12_000; // 12 seconds before relaxing interest filter
const MESSAGE_LIMIT_MAX = 5;
const MESSAGE_LIMIT_WINDOW_MS = 5_000;
const NEXT_LIMIT_MAX = 8;
const NEXT_LIMIT_WINDOW_MS = 60_000;
const REACTION_LIMIT_MAX = 15;
const REACTION_LIMIT_WINDOW_MS = 10_000;
const MAX_ROOM_HISTORY_BUFFER = 20;

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  consume(key: string, maxRequests: number, windowMs: number): {
    allowed: boolean;
    retryAfterMs: number;
  } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0];
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        retryAfterMs: Math.max(250, oldest + windowMs - now),
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return { allowed: true, retryAfterMs: 0 };
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }
}

export class MatchmakingEngine {
  private queue = new Map<string, QueueUser>(); // socketId -> QueueUser
  private rooms = new Map<string, ActiveRoom>(); // roomId -> ActiveRoom
  private socketToRoom = new Map<string, string>(); // socketId -> roomId
  private onlineSockets = new Set<string>();

  /**
   * Session-level blocklists:
   * - blockedTabs: tabId -> Set of blocked partner tabIds
   * - blockedDevices: deviceId -> Set of blocked partner deviceIds (when distinct)
   * - lastPartnerByTab: tabId -> most recent partner tabId (prevents instant re-match after Next/Leave)
   */
  private blockedTabs = new Map<string, Set<string>>();
  private blockedDevices = new Map<string, Set<string>>();
  private lastPartnerByTab = new Map<string, string>();

  public readonly messageLimiter = new SlidingWindowRateLimiter();
  public readonly nextLimiter = new SlidingWindowRateLimiter();
  public readonly reactionLimiter = new SlidingWindowRateLimiter();

  registerOnline(socketId: string): void {
    this.onlineSockets.add(socketId);
  }

  unregisterOnline(socketId: string): void {
    this.onlineSockets.delete(socketId);
    this.queue.delete(socketId);
  }

  getStats(openReports: number, activeBans: number): LiveStats {
    return {
      onlineUsers: this.onlineSockets.size,
      waitingUsers: this.queue.size,
      activeChats: this.rooms.size,
      openReports,
      activeBans,
    };
  }

  isGenderCompatible(a: { gender: Gender; wantGender: WantGender }, b: { gender: Gender; wantGender: WantGender }): boolean {
    const aAcceptsB = a.wantGender === 'anyone' || a.wantGender === b.gender;
    const bAcceptsA = b.wantGender === 'anyone' || b.wantGender === a.gender;
    return aAcceptsB && bAcceptsA;
  }

  blockPair(
    a: { tabId: string; deviceId: string },
    b: { tabId: string; deviceId: string }
  ): void {
    if (!this.blockedTabs.has(a.tabId)) this.blockedTabs.set(a.tabId, new Set());
    if (!this.blockedTabs.has(b.tabId)) this.blockedTabs.set(b.tabId, new Set());
    this.blockedTabs.get(a.tabId)!.add(b.tabId);
    this.blockedTabs.get(b.tabId)!.add(a.tabId);

    // Also block by deviceId when the two users are on different devices/browsers
    if (a.deviceId !== b.deviceId) {
      if (!this.blockedDevices.has(a.deviceId)) this.blockedDevices.set(a.deviceId, new Set());
      if (!this.blockedDevices.has(b.deviceId)) this.blockedDevices.set(b.deviceId, new Set());
      this.blockedDevices.get(a.deviceId)!.add(b.deviceId);
      this.blockedDevices.get(b.deviceId)!.add(a.deviceId);
    }
  }

  private isPairBlockedOrRecent(a: QueueUser, b: QueueUser): boolean {
    if (a.socketId === b.socketId || a.tabId === b.tabId) return true;

    if (this.blockedTabs.get(a.tabId)?.has(b.tabId)) return true;
    if (this.blockedTabs.get(b.tabId)?.has(a.tabId)) return true;

    if (a.deviceId !== b.deviceId) {
      if (this.blockedDevices.get(a.deviceId)?.has(b.deviceId)) return true;
      if (this.blockedDevices.get(b.deviceId)?.has(a.deviceId)) return true;
    }

    if (this.lastPartnerByTab.get(a.tabId) === b.tabId) return true;
    if (this.lastPartnerByTab.get(b.tabId) === a.tabId) return true;

    return false;
  }

  markLeftPartner(tabIdA: string, tabIdB: string): void {
    this.lastPartnerByTab.set(tabIdA, tabIdB);
    this.lastPartnerByTab.set(tabIdB, tabIdA);
  }

  clearLastPartner(tabId: string): void {
    this.lastPartnerByTab.delete(tabId);
  }

  enqueue(user: Omit<QueueUser, 'joinedAt' | 'lastPartnerTabId' | 'lastPartnerDeviceId'>): QueueUser {
    const entry: QueueUser = {
      ...user,
      joinedAt: Date.now(),
      lastPartnerTabId: this.lastPartnerByTab.get(user.tabId) ?? null,
      lastPartnerDeviceId: null,
    };
    this.queue.set(user.socketId, entry);
    return entry;
  }

  dequeue(socketId: string): void {
    this.queue.delete(socketId);
  }

  isInQueue(socketId: string): boolean {
    return this.queue.has(socketId);
  }

  getQueuePosition(socketId: string): number {
    let pos = 1;
    for (const id of this.queue.keys()) {
      if (id === socketId) return pos;
      pos += 1;
    }
    return 0;
  }

  private getSharedInterests(a: string[], b: string[]): string[] {
    if (a.length === 0 || b.length === 0) return [];
    const setB = new Set(b);
    return a.filter((tag) => setB.has(tag));
  }

  /**
   * Attempts to find the best compatible match for `targetSocketId` (or any waiting user).
   * - Respects gender preferences strictly.
   * - Respects self-match, recent-left, and block exclusions strictly.
   * - Prefers shared interests; relaxes interest requirement after 12 seconds in queue.
   */
  findMatchFor(targetSocketId: string): {
    room: ActiveRoom;
    sharedInterests: string[];
  } | null {
    const userA = this.queue.get(targetSocketId);
    if (!userA) return null;

    const now = Date.now();
    const aRelaxed = userA.interests.length === 0 || now - userA.joinedAt >= INTEREST_RELAX_MS;

    let bestCandidate: QueueUser | null = null;
    let bestShared: string[] = [];
    let bestScore = -1;

    for (const userB of this.queue.values()) {
      if (this.isPairBlockedOrRecent(userA, userB)) continue;
      if (!this.isGenderCompatible(userA, userB)) continue;

      const shared = this.getSharedInterests(userA.interests, userB.interests);
      const bRelaxed = userB.interests.length === 0 || now - userB.joinedAt >= INTEREST_RELAX_MS;

      // Before relaxation window expires, require shared interests if either side specified interests
      if (shared.length === 0) {
        if (!aRelaxed || !bRelaxed) {
          continue;
        }
      }

      // Score candidates: shared interests count heavily weighted, plus wait time tie-breaker
      const score = shared.length * 1000 + Math.min(999, Math.floor((now - userB.joinedAt) / 1000));
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = userB;
        bestShared = shared;
      }
    }

    if (!bestCandidate) return null;

    // Remove both users from queue and create room
    this.queue.delete(userA.socketId);
    this.queue.delete(bestCandidate.socketId);

    const participantA: RoomParticipant = {
      socketId: userA.socketId,
      deviceId: userA.deviceId,
      tabId: userA.tabId,
      ip: userA.ip,
      geo: userA.geo,
      gender: userA.gender,
      wantGender: userA.wantGender,
      interests: userA.interests,
    };

    const participantB: RoomParticipant = {
      socketId: bestCandidate.socketId,
      deviceId: bestCandidate.deviceId,
      tabId: bestCandidate.tabId,
      ip: bestCandidate.ip,
      geo: bestCandidate.geo,
      gender: bestCandidate.gender,
      wantGender: bestCandidate.wantGender,
      interests: bestCandidate.interests,
    };

    const room: ActiveRoom = {
      id: crypto.randomUUID(),
      createdAt: now,
      participants: [participantA, participantB],
      recentMessages: [],
      messageIds: new Set<string>(),
      reactions: new Map(),
    };

    this.rooms.set(room.id, room);
    this.socketToRoom.set(participantA.socketId, room.id);
    this.socketToRoom.set(participantB.socketId, room.id);

    // Once matched with someone new, clear their previous "just left" restriction
    // (Wait: keep lastPartner updated only when they leave THIS room)
    return { room, sharedInterests: bestShared };
  }

  /**
   * Periodic sweep for users whose 12-second interest filter has now relaxed.
   */
  sweepQueue(): Array<{ room: ActiveRoom; sharedInterests: string[] }> {
    const matches: Array<{ room: ActiveRoom; sharedInterests: string[] }> = [];
    const socketIds = Array.from(this.queue.keys());

    for (const socketId of socketIds) {
      if (!this.queue.has(socketId)) continue;
      const match = this.findMatchFor(socketId);
      if (match) {
        matches.push(match);
      }
    }

    return matches;
  }

  getRoomBySocket(socketId: string): ActiveRoom | null {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return null;
    return this.rooms.get(roomId) ?? null;
  }

  getPartnerInRoom(room: ActiveRoom, socketId: string): RoomParticipant | null {
    const [p1, p2] = room.participants;
    if (p1.socketId === socketId) return p2;
    if (p2.socketId === socketId) return p1;
    return null;
  }

  getSelfInRoom(room: ActiveRoom, socketId: string): RoomParticipant | null {
    const [p1, p2] = room.participants;
    if (p1.socketId === socketId) return p1;
    if (p2.socketId === socketId) return p2;
    return null;
  }

  appendRoomMessage(roomId: string, message: ChatMessage): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.messageIds.add(message.id);
    room.recentMessages.push(message);
    if (room.recentMessages.length > MAX_ROOM_HISTORY_BUFFER) {
      room.recentMessages.shift();
    }
  }

  toggleReaction(
    roomId: string,
    socketId: string,
    messageId: string,
    emoji: import('./types.ts').ReactionEmoji
  ): { applied: import('./types.ts').ReactionEmoji | null } | null {
    const room = this.rooms.get(roomId);
    if (!room || !room.messageIds.has(messageId)) return null;

    let msgMap = room.reactions.get(messageId);
    if (!msgMap) {
      msgMap = new Map();
      room.reactions.set(messageId, msgMap);
    }

    const current = msgMap.get(socketId);
    if (current === emoji) {
      msgMap.delete(socketId);
      return { applied: null };
    }

    msgMap.set(socketId, emoji);
    return { applied: emoji };
  }

  closeRoomBySocket(socketId: string): {
    room: ActiveRoom;
    leaver: RoomParticipant;
    partner: RoomParticipant;
  } | null {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return null;
    const room = this.rooms.get(roomId);
    if (!room) {
      this.socketToRoom.delete(socketId);
      return null;
    }

    const [p1, p2] = room.participants;
    const leaver = p1.socketId === socketId ? p1 : p2;
    const partner = p1.socketId === socketId ? p2 : p1;

    this.rooms.delete(roomId);
    this.socketToRoom.delete(p1.socketId);
    this.socketToRoom.delete(p2.socketId);

    this.markLeftPartner(leaver.tabId, partner.tabId);

    return { room, leaver, partner };
  }

  checkMessageRateLimit(key: string) {
    return this.messageLimiter.consume(key, MESSAGE_LIMIT_MAX, MESSAGE_LIMIT_WINDOW_MS);
  }

  checkNextRateLimit(key: string) {
    return this.nextLimiter.consume(key, NEXT_LIMIT_MAX, NEXT_LIMIT_WINDOW_MS);
  }

  checkReactionRateLimit(key: string) {
    return this.reactionLimiter.consume(key, REACTION_LIMIT_MAX, REACTION_LIMIT_WINDOW_MS);
  }
}

export function sanitizeInterests(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09FF\s-]/g, '')
      .trim()
      .slice(0, 24);
    if (tag.length >= 2 && !seen.has(tag)) {
      seen.add(tag);
      clean.push(tag);
      if (clean.length >= 5) break;
    }
  }
  return clean;
}

export function isValidGender(v: unknown): v is Gender {
  return v === 'male' || v === 'female';
}

export function isValidWantGender(v: unknown): v is WantGender {
  return v === 'male' || v === 'female' || v === 'anyone';
}

export function sanitizeGeoForPartner(geo: GeoInfo): GeoInfo {
  return {
    countryCode: geo.countryCode,
    countryName: geo.countryName,
  };
}
