import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Ban } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { ChatScreen } from './components/ChatScreen';
import { EntryScreen } from './components/EntryScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RulesView } from './components/RulesView';
import { WaitingScreen } from './components/WaitingScreen';
import {
  applyTheme,
  getDeviceId,
  getInitialColorTheme,
  getInitialThemeMode,
  getTabId,
  hasSavedThemeMode,
  type ColorTheme,
  type ThemeMode,
} from './lib/identity';
import type {
  BannedInfo,
  ChatMessageItem,
  PartnerInfo,
  ReactionEmoji,
  ReplyTarget,
  ReportReason,
  UserPreferences,
} from './types';
import {
  getInitialSoundEnabled,
  playMatchSound,
  playReactionSound,
  playReceiveSound,
  playSendSound,
  saveSoundEnabled,
  unlockAudio,
} from './lib/sound';

type AppRoute = 'main' | 'rules' | 'admin';
type ChatStage = 'entry' | 'waiting' | 'chat';

function resolveRouteFromPath(): AppRoute {
  const pathname = window.location.pathname;
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/rules')) return 'rules';
  return 'main';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(resolveRouteFromPath);
  const [stage, setStage] = useState<ChatStage>('entry');
  const [themeMode, setThemeMode] = useState<ThemeMode>(getInitialThemeMode);
  const [colorTheme, setColorTheme] = useState<ColorTheme>(getInitialColorTheme);
  const [userSetMode, setUserSetMode] = useState<boolean>(hasSavedThemeMode);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(getInitialSoundEnabled);

  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [preferences, setPreferences] = useState<UserPreferences>({
    gender: 'male',
    wantGender: 'anyone',
    interests: [],
    agreed18: false,
  });
  const [hasSubmittedEntry, setHasSubmittedEntry] = useState(false);

  const [relaxedAfterMs, setRelaxedAfterMs] = useState(12000);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [partner, setPartner] = useState<PartnerInfo | null>(null);
  const [sharedInterests, setSharedInterests] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partnerLeftReason, setPartnerLeftReason] = useState<string | null>(null);

  const [entryError, setEntryError] = useState<string | null>(null);
  const [moderationWarning, setModerationWarning] = useState<{
    message: string;
    strikes?: number;
    maxStrikes?: number;
  } | null>(null);
  const [rateLimitWarning, setRateLimitWarning] = useState<string | null>(null);
  const [bannedInfo, setBannedInfo] = useState<BannedInfo | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const roomIdRef = useRef<string | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const incomingSoundIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    saveSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    applyTheme(themeMode, colorTheme, userSetMode);
  }, [themeMode, colorTheme, userSetMode]);

  // Listen to OS theme changes when user hasn't explicitly overridden mode
  useEffect(() => {
    if (userSetMode || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setThemeMode(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [userSetMode]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRouteFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    const nextPath =
      nextRoute === 'admin' ? '/admin' : nextRoute === 'rules' ? '/rules' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(nextRoute);
  }, []);

  // Fetch initial online count + connect Socket.IO
  useEffect(() => {
    const serverUrl =
      import.meta.env.VITE_SERVER_URL?.trim() ||
      (import.meta.env.PROD ? 'https://sterio-chat-server.onrender.com' : undefined);
    const statsUrl = serverUrl ? new URL('/api/stats', serverUrl) : '/api/stats';

    fetch(statsUrl)
      .then((res) => res.json())
      .then((data: { online?: number }) => {
        if (typeof data.online === 'number') {
          setOnlineCount(Math.max(1, data.online));
        }
      })
      .catch(() => {});

    const deviceId = getDeviceId();
    const tabId = getTabId();

    const socket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      auth: { deviceId, tabId },
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setEntryError(null);
    });

    socket.on('connect_error', (error) => {
      setEntryError(`Unable to connect to the chat server: ${error.message}`);
      setStage((current) => (current === 'waiting' ? 'entry' : current));
    });

    socket.on('stats:online', (payload: { count?: number }) => {
      if (typeof payload?.count === 'number') {
        setOnlineCount(Math.max(1, payload.count));
      }
    });

    socket.on('banned', (payload: BannedInfo) => {
      setBannedInfo(payload);
      setStage('entry');
      setRoomId(null);
      setPartner(null);
    });

    socket.on('queue:waiting', (payload: { relaxedAfterMs?: number }) => {
      if (payload?.relaxedAfterMs) {
        setRelaxedAfterMs(payload.relaxedAfterMs);
      }
      setStage('waiting');
      setEntryError(null);
    });

    socket.on('queue:error', (payload: { message?: string }) => {
      setEntryError(payload?.message || 'Unable to join queue.');
      setStage('entry');
    });

    socket.on(
      'chat:matched',
      (payload: {
        roomId: string;
        partner: PartnerInfo;
        sharedInterests: string[];
      }) => {
        setRoomId(payload.roomId);
        setPartner(payload.partner);
        setSharedInterests(payload.sharedInterests ?? []);
        setMessages([]);
        incomingSoundIdsRef.current.clear();
        setPartnerTyping(false);
        setPartnerLeftReason(null);
        setModerationWarning(null);
        setRateLimitWarning(null);
        setStage('chat');
        playMatchSound(soundEnabledRef.current);
      }
    );

    socket.on(
      'chat:message:ack',
      (payload: {
        clientMsgId: string;
        id: string;
        status: 'sent';
        timestamp: number;
      }) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === payload.clientMsgId
              ? { ...m, id: payload.id, status: payload.status, timestamp: payload.timestamp }
              : m
          )
        );
      }
    );

    socket.on(
      'chat:message',
      (payload: {
        id: string;
        roomId: string;
        text: string;
        timestamp: number;
        replyTo?: ReplyTarget;
      }) => {
        if (payload.roomId !== roomIdRef.current) return;
        const alreadyProcessed = incomingSoundIdsRef.current.has(payload.id);
        if (!alreadyProcessed) {
          incomingSoundIdsRef.current.add(payload.id);
          playReceiveSound(soundEnabledRef.current);
        }
        setMessages((prev) => {
          if (prev.some((m) => m.id === payload.id)) return prev;
          return [
            ...prev,
            {
              id: payload.id,
              sender: 'stranger',
              text: payload.text,
              timestamp: payload.timestamp,
              replyTo: payload.replyTo,
            },
          ];
        });
        socket.emit('chat:delivered', {
          roomId: payload.roomId,
          messageId: payload.id,
        });
      }
    );

    socket.on(
      'chat:status',
      (payload: { roomId: string; messageId: string; status: 'delivered' | 'seen' }) => {
        if (payload.roomId !== roomIdRef.current) return;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== payload.messageId) return m;
            if (m.status === 'seen' && payload.status === 'delivered') return m;
            return { ...m, status: payload.status };
          })
        );
      }
    );

    socket.on(
      'chat:reaction_update',
      (payload: {
        roomId: string;
        messageId: string;
        actor: 'me' | 'stranger';
        emoji: ReactionEmoji | null;
      }) => {
        if (payload.roomId !== roomIdRef.current) return;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== payload.messageId) return m;
            const nextReactions = { ...(m.reactions ?? {}) };
            if (payload.emoji === null) {
              delete nextReactions[payload.actor];
            } else {
              nextReactions[payload.actor] = payload.emoji;
            }
            return { ...m, reactions: nextReactions };
          })
        );
        if (payload.actor === 'stranger' && payload.emoji !== null) {
          playReactionSound(soundEnabledRef.current);
        }
      }
    );

    socket.on('chat:partner_typing', (payload: { isTyping: boolean }) => {
      setPartnerTyping(Boolean(payload?.isTyping));
    });

    socket.on('chat:partner_left', (payload: { reason?: string }) => {
      setPartnerTyping(false);
      setPartnerLeftReason(payload?.reason || 'disconnected');
    });

    socket.on(
      'chat:blocked',
      (payload: {
        clientMsgId?: string;
        message: string;
        strikes?: number;
        maxStrikes?: number;
      }) => {
        if (payload.clientMsgId) {
          setMessages((prev) => prev.filter((m) => m.clientMsgId !== payload.clientMsgId));
        }
        setModerationWarning({
          message: payload.message,
          strikes: payload.strikes,
          maxStrikes: payload.maxStrikes,
        });
      }
    );

    socket.on('chat:rate_limited', (payload: { message: string }) => {
      setRateLimitWarning(payload.message);
    });

    socket.on('chat:report_submitted', () => {
      setPartnerLeftReason('ended');
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          sender: 'system',
          text: 'Reported & blocked.',
          timestamp: Date.now(),
        },
      ]);
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const handleStartChat = (prefs: UserPreferences) => {
    setPreferences(prefs);
    setHasSubmittedEntry(true);
    setEntryError(null);
    setStage('waiting');
    socketRef.current?.emit('queue:join', prefs);
  };

  const handleCancelWaiting = () => {
    socketRef.current?.emit('queue:leave');
    setStage('entry');
  };

  const handleNext = () => {
    setPartnerTyping(false);
    setModerationWarning(null);
    setRateLimitWarning(null);
    socketRef.current?.emit('chat:next', preferences);
  };

  const handleLeave = () => {
    socketRef.current?.emit('queue:leave');
    setRoomId(null);
    setPartner(null);
    setMessages([]);
    setPartnerTyping(false);
    setPartnerLeftReason(null);
    setStage('entry');
  };

  const handleSendMessage = (text: string, replyTo?: ReplyTarget) => {
    if (!roomId || !socketRef.current) return;
    const clientMsgId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    setModerationWarning(null);
    setRateLimitWarning(null);

    setMessages((prev) => [
      ...prev,
      {
        id: clientMsgId,
        clientMsgId,
        sender: 'me',
        text,
        timestamp: Date.now(),
        status: 'sending',
        replyTo,
      },
    ]);

    socketRef.current.emit('chat:message', {
      roomId,
      clientMsgId,
      text,
      replyTo,
    });
    playSendSound(soundEnabledRef.current);
  };

  const handleTypingChange = useCallback((isTyping: boolean) => {
    if (!roomIdRef.current) return;
    socketRef.current?.emit('chat:typing', {
      roomId: roomIdRef.current,
      isTyping,
    });
  }, []);

  const handleMarkSeen = useCallback((messageIds: string[]) => {
    if (!roomIdRef.current || messageIds.length === 0) return;
    socketRef.current?.emit('chat:seen', {
      roomId: roomIdRef.current,
      messageIds,
    });
  }, []);

  const handleReact = useCallback((messageId: string, emoji: ReactionEmoji) => {
    if (!roomIdRef.current || !socketRef.current) return;
    if (messageId.startsWith('tmp_')) return;
    socketRef.current.emit('chat:reaction', {
      roomId: roomIdRef.current,
      messageId,
      emoji,
    });
  }, []);

  const handleReport = (reason: ReportReason) => {
    if (!roomId) return;
    socketRef.current?.emit('chat:report', { roomId, reason });
  };

  const handleBlock = () => {
    if (!roomId) return;
    socketRef.current?.emit('chat:block', { roomId });
    setPartnerLeftReason('ended');
    setMessages((prev) => [
      ...prev,
      {
        id: `sys_${Date.now()}`,
        sender: 'system',
        text: 'Stranger blocked.',
        timestamp: Date.now(),
      },
    ]);
  };

  const toggleThemeMode = () => {
    setUserSetMode(true);
    setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleSelectColorTheme = (nextTheme: ColorTheme) => {
    setColorTheme(nextTheme);
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        unlockAudio();
      }
      return next;
    });
  };

  if (route === 'admin') {
    return (
      <>
        <AdminPanel onBackHome={() => navigate('main')} />
        <OfflineIndicator />
      </>
    );
  }

  if (route === 'rules') {
    return (
      <>
        <RulesView onBack={() => navigate('main')} />
        <OfflineIndicator />
      </>
    );
  }

  if (bannedInfo) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)] p-4">
        <div className="w-full max-w-sm rounded-3xl border border-rose-500/30 bg-[var(--bg-surface)] p-6 text-center space-y-3 shadow-lg">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-500">
            <Ban className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold">Banned</h1>
          <p className="text-xs text-[var(--text-secondary)]">{bannedInfo.reason}</p>
          <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
            {bannedInfo.permanent || !bannedInfo.expiresAt
              ? 'Permanent'
              : `Until ${new Date(bannedInfo.expiresAt).toLocaleString()}`}
          </p>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <>
      {stage === 'entry' && (
        <EntryScreen
          initialPrefs={hasSubmittedEntry ? preferences : { wantGender: 'anyone' }}
          onlineCount={onlineCount}
          themeMode={themeMode}
          colorTheme={colorTheme}
          onToggleThemeMode={toggleThemeMode}
          onSelectColorTheme={handleSelectColorTheme}
          onOpenRules={() => navigate('rules')}
          onOpenAdmin={() => navigate('admin')}
          onStartChat={handleStartChat}
          errorMessage={entryError}
        />
      )}

      {stage === 'waiting' && (
        <WaitingScreen
          preferences={preferences}
          relaxedAfterMs={relaxedAfterMs}
          onCancel={handleCancelWaiting}
        />
      )}

      {stage === 'chat' && roomId && partner && (
        <ChatScreen
          roomId={roomId}
          partner={partner}
          sharedInterests={sharedInterests}
          onlineCount={onlineCount}
          messages={messages}
          partnerTyping={partnerTyping}
          partnerLeftReason={partnerLeftReason}
          moderationWarning={moderationWarning}
          rateLimitWarning={rateLimitWarning}
          themeMode={themeMode}
          colorTheme={colorTheme}
          soundEnabled={soundEnabled}
          onToggleThemeMode={toggleThemeMode}
          onSelectColorTheme={handleSelectColorTheme}
          onToggleSound={handleToggleSound}
          onSendMessage={handleSendMessage}
          onTypingChange={handleTypingChange}
          onMarkSeen={handleMarkSeen}
          onReact={handleReact}
          onNext={handleNext}
          onLeave={handleLeave}
          onReport={handleReport}
          onBlock={handleBlock}
          onDismissWarning={() => {
            setModerationWarning(null);
            setRateLimitWarning(null);
          }}
        />
      )}

      <OfflineIndicator />
    </>
  );
}
