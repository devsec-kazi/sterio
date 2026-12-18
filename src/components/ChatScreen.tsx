import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Ban,
  Check,
  CheckCheck,
  Copy,
  CornerUpLeft,
  Flag,
  LogOut,
  Moon,
  MoreVertical,
  Palette,
  RefreshCw,
  Send,
  SmilePlus,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ALLOWED_REACTIONS,
  type ChatMessageItem,
  type PartnerInfo,
  type ReactionEmoji,
  type ReplyTarget,
  type ReportReason,
} from '../types';
import { FlagBox, GenderBadge, StereoLogo } from './BrandMark';
import { COLOR_THEMES, type ColorTheme, type ThemeMode } from '../lib/identity';
import { useVisualViewport } from '../hooks/useVisualViewport';

interface ChatScreenProps {
  roomId: string;
  partner: PartnerInfo;
  sharedInterests: string[];
  onlineCount: number;
  messages: ChatMessageItem[];
  partnerTyping: boolean;
  partnerLeftReason: string | null;
  moderationWarning: { message: string; strikes?: number; maxStrikes?: number } | null;
  rateLimitWarning: string | null;
  themeMode: ThemeMode;
  colorTheme: ColorTheme;
  soundEnabled: boolean;
  onToggleThemeMode: () => void;
  onSelectColorTheme: (theme: ColorTheme) => void;
  onToggleSound: () => void;
  onSendMessage: (text: string, replyTo?: ReplyTarget) => void;
  onTypingChange: (isTyping: boolean) => void;
  onMarkSeen: (messageIds: string[]) => void;
  onReact: (messageId: string, emoji: ReactionEmoji) => void;
  onNext: () => void;
  onLeave: () => void;
  onReport: (reason: ReportReason) => void;
  onBlock: () => void;
  onDismissWarning: () => void;
}

const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'abuse', label: 'Abuse' },
  { value: 'spam', label: 'Spam / Links' },
  { value: 'sexual', label: 'Sexual' },
  { value: 'other', label: 'Other' },
];

const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const LONG_PRESS_MS = 450;
const DOUBLE_TAP_MS = 300;

export const ChatScreen: React.FC<ChatScreenProps> = ({
  partner,
  sharedInterests,
  onlineCount,
  messages,
  partnerTyping,
  partnerLeftReason,
  moderationWarning,
  rateLimitWarning,
  themeMode,
  colorTheme,
  soundEnabled,
  onToggleThemeMode,
  onSelectColorTheme,
  onToggleSound,
  onSendMessage,
  onTypingChange,
  onMarkSeen,
  onReact,
  onNext,
  onLeave,
  onReport,
  onBlock,
  onDismissWarning,
}) => {
  const [inputText, setInputText] = useState('');
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [selectedReportReason, setSelectedReportReason] = useState<ReportReason>('abuse');
  const [menuOpen, setMenuOpen] = useState(false);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);

  // Floating reaction bar state
  const [activeBar, setActiveBar] = useState<{
    msgId: string;
    placeBelow: boolean;
  } | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // Swipe-to-reply + long-press + double-tap gesture state
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    msgId: string;
    moved: boolean;
    targetEl: HTMLElement | null;
  } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastTapRef = useRef<{ msgId: string; time: number } | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingActiveRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const prevMsgLengthRef = useRef(0);
  const viewport = useVisualViewport();

  const isDisconnected = partnerLeftReason !== null;

  const formatGapTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  // Close top-bar menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // Close floating reaction bar on Escape
  useEffect(() => {
    if (!activeBar) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveBar(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeBar]);

  // Auto-scroll & unread indicator
  useEffect(() => {
    const el = feedRef.current;
    if (!el) return;

    const addedCount = messages.length - prevMsgLengthRef.current;
    prevMsgLengthRef.current = messages.length;

    if (addedCount > 0) {
      if (isAtBottom) {
        requestAnimationFrame(() => {
          el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
        });
        setUnreadCount(0);
      } else {
        setUnreadCount((c) => c + addedCount);
      }
    }
  }, [messages.length, isAtBottom]);

  useEffect(() => {
    if (partnerTyping && isAtBottom && feedRef.current) {
      feedRef.current.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [partnerTyping, isAtBottom]);

  // Keep latest messages visible when mobile keyboard opens/resizes viewport
  useEffect(() => {
    if (isAtBottom && feedRef.current) {
      requestAnimationFrame(() => {
        if (feedRef.current) {
          feedRef.current.scrollTop = feedRef.current.scrollHeight;
        }
      });
    }
  }, [viewport.height, isAtBottom]);

  // Emit "Seen" ONLY when tab is visible and focused
  useEffect(() => {
    const checkAndEmitSeen = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) {
        return;
      }
      const unseenIds = messages
        .filter((m) => m.sender === 'stranger' && !seenIdsRef.current.has(m.id))
        .map((m) => m.id);

      if (unseenIds.length > 0) {
        unseenIds.forEach((id) => seenIdsRef.current.add(id));
        onMarkSeen(unseenIds);
      }
    };

    checkAndEmitSeen();
    window.addEventListener('focus', checkAndEmitSeen);
    document.addEventListener('visibilitychange', checkAndEmitSeen);

    return () => {
      window.removeEventListener('focus', checkAndEmitSeen);
      document.removeEventListener('visibilitychange', checkAndEmitSeen);
    };
  }, [messages, onMarkSeen]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const openReactionBar = (msgId: string, element?: HTMLElement | null) => {
    let placeBelow = false;
    if (element && feedRef.current) {
      const bubbleRect = element.getBoundingClientRect();
      const feedRect = feedRef.current.getBoundingClientRect();
      if (bubbleRect.top - feedRect.top < 78) {
        placeBelow = true;
      }
    }
    setActiveBar({ msgId, placeBelow });
  };

  const handleScroll = () => {
    if (activeBar) setActiveBar(null);
    const el = feedRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
    setIsAtBottom(nearBottom);
    if (nearBottom) {
      setUnreadCount(0);
    }
  };

  const scrollToBottom = () => {
    const el = feedRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setUnreadCount(0);
    setIsAtBottom(true);
  };

  const triggerTypingUpdate = (nextValue: string) => {
    if (isDisconnected) return;

    if (nextValue.trim().length > 0) {
      if (!isTypingActiveRef.current) {
        isTypingActiveRef.current = true;
        onTypingChange(true);
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        isTypingActiveRef.current = false;
        onTypingChange(false);
      }, 2400);
    } else if (isTypingActiveRef.current) {
      isTypingActiveRef.current = false;
      onTypingChange(false);
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value.slice(0, 500);
    setInputText(val);
    triggerTypingUpdate(val);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const submitMessage = () => {
    if (isDisconnected) return;
    const trimmed = inputText.trim();
    if (!trimmed) return;

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (isTypingActiveRef.current) {
      isTypingActiveRef.current = false;
      onTypingChange(false);
    }

    onSendMessage(trimmed, replyTarget ?? undefined);
    setInputText('');
    setReplyTarget(null);
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.focus();
    }
  };

  const handleSelectReply = (msg: ChatMessageItem) => {
    if (msg.sender === 'system' || isDisconnected) return;
    setActiveBar(null);
    setReplyTarget({
      id: msg.id,
      text: msg.text.slice(0, 120),
      sender: msg.sender,
    });
    inputRef.current?.focus();
  };

  const handleCopyMessage = async (msg: ChatMessageItem) => {
    setActiveBar(null);
    try {
      await navigator.clipboard?.writeText(msg.text);
      setCopiedMsgId(msg.id);
      setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msg.id ? null : curr));
      }, 1400);
    } catch {
      // Clipboard blocked or unavailable
    }
  };

  const handleBubbleTouchStart = (e: React.TouchEvent<HTMLDivElement>, msg: ChatMessageItem) => {
    if (msg.sender === 'system' || isDisconnected) return;
    const touch = e.touches[0];
    const targetEl = e.currentTarget;
    longPressTriggeredRef.current = false;
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      msgId: msg.id,
      moved: false,
      targetEl,
    };

    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      if (!touchStartRef.current || touchStartRef.current.msgId !== msg.id) return;
      longPressTriggeredRef.current = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Ignore vibrate failure
      }
      setSwipingMsgId(null);
      setSwipeOffset(0);
      openReactionBar(msg.id, touchStartRef.current.targetEl);
    }, LONG_PRESS_MS);
  };

  const handleBubbleTouchMove = (e: React.TouchEvent<HTMLDivElement>, msg: ChatMessageItem) => {
    if (!touchStartRef.current || touchStartRef.current.msgId !== msg.id) return;
    const touch = e.touches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;

    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      touchStartRef.current.moved = true;
      clearLongPressTimer();
    }

    if (Math.abs(dy) > 28 && dx < 20) {
      touchStartRef.current = null;
      setSwipingMsgId(null);
      setSwipeOffset(0);
      return;
    }

    if (dx > 12) {
      setSwipingMsgId(msg.id);
      setSwipeOffset(Math.min(56, dx));
    }
  };

  const handleBubbleTouchEnd = (msg: ChatMessageItem) => {
    clearLongPressTimer();
    const startState = touchStartRef.current;
    touchStartRef.current = null;

    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      setSwipingMsgId(null);
      setSwipeOffset(0);
      return;
    }

    if (swipingMsgId === msg.id && swipeOffset >= 42) {
      handleSelectReply(msg);
      setSwipingMsgId(null);
      setSwipeOffset(0);
      return;
    }

    setSwipingMsgId(null);
    setSwipeOffset(0);

    if (startState && !startState.moved && msg.sender !== 'system' && !isDisconnected) {
      const now = Date.now();
      if (
        lastTapRef.current &&
        lastTapRef.current.msgId === msg.id &&
        now - lastTapRef.current.time < DOUBLE_TAP_MS
      ) {
        lastTapRef.current = null;
        onReact(msg.id, '❤️');
      } else {
        lastTapRef.current = { msgId: msg.id, time: now };
      }
    }
  };

  // Identify the last message sent by the user for the single "Seen" indicator
  let lastMyMsgIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].sender === 'me') {
      lastMyMsgIndex = i;
      break;
    }
  }

  return (
    <div
      style={
        viewport.height !== null
          ? { height: `${viewport.height}px`, top: `${viewport.offsetTop}px` }
          : { height: '100dvh', top: '0px' }
      }
      className="fixed inset-x-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
    >
      {/* Fixed Solid Single-Row Header (never moves or shifts) */}
      <header className="shrink-0 z-40 border-b border-[var(--border-color)] bg-[var(--bg-surface)] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-2.5 sm:px-5 h-16">
          {/* Left: Small Stereo Logo + 28x20 Flag Box with Country below + Gender Badge */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="flex items-center gap-1.5 shrink-0">
              <StereoLogo size="xs" />
              <span className="hidden md:inline font-display text-sm font-bold tracking-tight">
                Strandom
              </span>
            </div>

            <div className="flex flex-col items-center justify-center shrink-0 min-w-0">
              <FlagBox
                countryCode={partner.countryCode}
                countryName={partner.countryName}
              />
              <span className="mt-0.5 text-[10px] leading-tight font-medium text-[var(--text-muted)] truncate max-w-[64px] sm:max-w-[96px] text-center">
                {partner.countryName}
              </span>
            </div>

            <GenderBadge gender={partner.gender} />
          </div>

          {/* Right: Live Online Count + Next, Report, Menu */}
          <div className="flex items-center gap-1 shrink-0">
            <div
              aria-label={`${onlineCount.toLocaleString()} online`}
              className="inline-flex items-center gap-1 px-1.5 sm:px-2 text-[11px] font-medium font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              <span>{onlineCount.toLocaleString()}</span>
            </div>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next stranger"
              title="Next"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-on)] hover:bg-[var(--accent-hover)] active:scale-95 transition-all cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              aria-label="Report stranger"
              title="Report"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Flag className="w-4 h-4" />
            </button>

            {/* Menu: Dark/Light + Sound Toggle + 4 Themes + Leave */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Chat menu"
                aria-expanded={menuOpen}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1.5 shadow-xl z-50 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={onToggleThemeMode}
                    className="w-full min-h-[44px] flex items-center justify-between rounded-xl px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      {themeMode === 'dark' ? (
                        <Sun className="w-4 h-4 text-[var(--text-secondary)]" />
                      ) : (
                        <Moon className="w-4 h-4 text-[var(--text-secondary)]" />
                      )}
                      <span>{themeMode === 'dark' ? 'Light mode' : 'Dark mode'}</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={onToggleSound}
                    className="w-full min-h-[44px] flex items-center justify-between rounded-xl px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      {soundEnabled ? (
                        <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-[var(--text-muted)]" />
                      )}
                      <span>Sound effects</span>
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {soundEnabled ? 'On' : 'Off'}
                    </span>
                  </button>

                  <div className="px-3 pt-1.5 pb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Theme</span>
                  </div>

                  <div className="grid grid-cols-2 gap-1 px-1 pb-1">
                    {COLOR_THEMES.map((item) => {
                      const active = colorTheme === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectColorTheme(item.id)}
                          className={`min-h-[38px] flex items-center gap-2 rounded-xl px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: item.swatch }}
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="border-t border-[var(--border-color)] pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onLeave();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Leave chat</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Scrollable Chat Feed (ONLY this area scrolls) */}
      <div className="relative flex-1 min-h-0 flex flex-col mx-auto w-full max-w-3xl">
        {/* Tap-outside backdrop to dismiss floating reaction bar */}
        {activeBar && (
          <div
            aria-hidden="true"
            onClick={() => setActiveBar(null)}
            className="fixed inset-0 z-30"
          />
        )}

        <div
          ref={feedRef}
          onScroll={handleScroll}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-5 py-4"
        >
          {/* Minimal Connection Notice */}
          <div className="flex flex-col items-center gap-1 py-2 mb-2 text-center">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Connected · {partner.countryName}
            </span>
            {sharedInterests.length > 0 && (
              <span className="text-[11px] font-medium text-[var(--accent-text)]">
                {sharedInterests.join(' · ')}
              </span>
            )}
          </div>

          {/* Messages */}
          {messages.map((msg, idx) => {
            if (msg.sender === 'system') {
              return (
                <div
                  key={msg.id}
                  className="text-center text-xs text-[var(--text-muted)] py-2"
                >
                  {msg.text}
                </div>
              );
            }

            // Find previous and next non-system messages for 30-min gap & grouping
            let prevChatMsg: ChatMessageItem | null = null;
            for (let i = idx - 1; i >= 0; i--) {
              if (messages[i].sender !== 'system') {
                prevChatMsg = messages[i];
                break;
              }
            }

            const prevDirect = idx > 0 ? messages[idx - 1] : null;
            const nextDirect = idx < messages.length - 1 ? messages[idx + 1] : null;

            const showTimeSeparator = Boolean(
              prevChatMsg && msg.timestamp - prevChatMsg.timestamp > THIRTY_MINUTES_MS
            );

            const hasGapBefore = Boolean(
              prevDirect &&
                prevDirect.sender !== 'system' &&
                msg.timestamp - prevDirect.timestamp > THIRTY_MINUTES_MS
            );
            const hasGapAfter = Boolean(
              nextDirect &&
                nextDirect.sender !== 'system' &&
                nextDirect.timestamp - msg.timestamp > THIRTY_MINUTES_MS
            );

            const sameAsPrev = Boolean(
              prevDirect && prevDirect.sender === msg.sender && !hasGapBefore
            );
            const sameAsNext = Boolean(
              nextDirect && nextDirect.sender === msg.sender && !hasGapAfter
            );

            const isMe = msg.sender === 'me';
            const activeOffset = swipingMsgId === msg.id ? swipeOffset : 0;
            const isBarOpen = activeBar?.msgId === msg.id;

            const myEmoji = msg.reactions?.me;
            const strangerEmoji = msg.reactions?.stranger;
            const hasReactions = Boolean(myEmoji || strangerEmoji);

            // Instagram-style bubble corner rounding
            const radiusClasses = isMe
              ? `rounded-[22px] ${sameAsPrev ? 'rounded-tr-[6px]' : ''} ${
                  sameAsNext ? 'rounded-br-[6px]' : ''
                }`
              : `rounded-[22px] ${sameAsPrev ? 'rounded-tl-[6px]' : ''} ${
                  sameAsNext ? 'rounded-bl-[6px]' : ''
                }`;

            // Deduplicate identical emojis from both users as "❤️ 2"
            const sameBoth = Boolean(myEmoji && strangerEmoji && myEmoji === strangerEmoji);
            const reactionKey = `${myEmoji ?? ''}-${strangerEmoji ?? ''}`;

            return (
              <React.Fragment key={msg.id}>
                {showTimeSeparator && (
                  <div className="my-3 text-center text-[11px] font-medium text-[var(--text-muted)] select-none">
                    {formatGapTime(msg.timestamp)}
                  </div>
                )}

                <div
                  className={`${sameAsPrev ? 'mt-[2px]' : 'mt-3'} ${
                    hasReactions ? 'mb-3.5' : ''
                  }`}
                >
                  <div
                    onTouchStart={(e) => handleBubbleTouchStart(e, msg)}
                    onTouchMove={(e) => handleBubbleTouchMove(e, msg)}
                    onTouchEnd={() => handleBubbleTouchEnd(msg)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!isDisconnected) {
                        openReactionBar(msg.id, e.currentTarget);
                      }
                    }}
                    className={`group relative flex items-center gap-1.5 animate-message-in ${
                      isMe ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {activeOffset > 12 && (
                      <div
                        style={{ opacity: Math.min(1, activeOffset / 42) }}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0"
                      >
                        <CornerUpLeft className="w-4 h-4" />
                      </div>
                    )}

                    {/* Desktop hover controls on left of own message */}
                    {isMe && !isDisconnected && (
                      <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReactionBar(msg.id, e.currentTarget.closest('.group'));
                          }}
                          aria-label="React"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                        >
                          <SmilePlus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectReply(msg)}
                          aria-label="Reply"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                        >
                          <CornerUpLeft className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Message Bubble Wrapper */}
                    <div
                      onDoubleClick={() => {
                        if (!isDisconnected) {
                          onReact(msg.id, '❤️');
                        }
                      }}
                      style={{
                        ...(activeOffset > 0 ? { transform: `translateX(${activeOffset}px)` } : {}),
                      }}
                      className="relative max-w-[80%] sm:max-w-[68%] transition-transform duration-75"
                    >
                      {/* Floating Reaction Bar */}
                      {isBarOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onTouchStart={(e) => e.stopPropagation()}
                          className={`absolute ${
                            activeBar.placeBelow ? 'top-full mt-2' : 'bottom-full mb-2'
                          } ${
                            isMe ? 'right-0' : 'left-0'
                          } z-40 flex flex-wrap sm:flex-nowrap items-center gap-0.5 max-w-[calc(100vw-24px)] rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 shadow-xl animate-reaction-pop`}
                        >
                          {ALLOWED_REACTIONS.map((emoji) => {
                            const selected = myEmoji === emoji;
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => {
                                  onReact(msg.id, emoji);
                                  setActiveBar(null);
                                }}
                                aria-label={`React ${emoji}`}
                                className={`w-9 h-9 rounded-full flex items-center justify-center text-lg transition-transform hover:scale-125 active:scale-95 cursor-pointer ${
                                  selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
                                }`}
                              >
                                {emoji}
                              </button>
                            );
                          })}

                          <div className="w-px h-5 bg-[var(--border-color)] mx-1 shrink-0" />

                          <button
                            type="button"
                            onClick={() => handleSelectReply(msg)}
                            className="h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <CornerUpLeft className="w-3.5 h-3.5" />
                            <span>Reply</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg)}
                            className="h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </button>
                        </div>
                      )}

                      {/* Actual Instagram-style Bubble (no timestamps inside) */}
                      <div
                        style={{
                          background: isMe ? 'var(--bubble-me)' : 'var(--bubble-stranger)',
                          color: isMe ? 'var(--bubble-me-text)' : 'var(--bubble-stranger-text)',
                        }}
                        className={`${radiusClasses} px-4 py-2.5 text-[15px] leading-snug shadow-xs select-none sm:select-text ${
                          isMe ? '' : 'border border-[var(--border-color)]'
                        }`}
                      >
                        {msg.replyTo && (
                          <div
                            className={`mb-1.5 rounded-2xl px-2.5 py-1.5 text-xs ${
                              isMe
                                ? 'bg-black/15 text-white/90'
                                : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <p className="font-semibold text-[10px] opacity-80">
                              {msg.replyTo.sender === 'me' ? 'You' : 'Stranger'}
                            </p>
                            <p className="line-clamp-2 break-words">{msg.replyTo.text}</p>
                          </div>
                        )}

                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      </div>

                      {/* Corner Reaction Badge */}
                      {hasReactions && (
                        <button
                          key={reactionKey}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (myEmoji && !isDisconnected) {
                              onReact(msg.id, myEmoji);
                            }
                          }}
                          title={myEmoji ? 'Tap to remove your reaction' : undefined}
                          aria-label={
                            myEmoji
                              ? `Reactions: ${strangerEmoji ?? ''} ${myEmoji}. Tap to remove yours.`
                              : `Reaction: ${strangerEmoji}`
                          }
                          className={`absolute -bottom-3 ${
                            isMe ? 'left-2' : 'right-2'
                          } z-10 inline-flex items-center gap-1 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs shadow-sm ring-2 ring-[var(--bg-canvas)] animate-reaction-pop ${
                            myEmoji && !isDisconnected ? 'cursor-pointer hover:scale-105' : 'cursor-default'
                          }`}
                        >
                          {sameBoth ? (
                            <>
                              <span>{myEmoji}</span>
                              <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                                2
                              </span>
                            </>
                          ) : (
                            <>
                              {strangerEmoji && <span>{strangerEmoji}</span>}
                              {myEmoji && <span>{myEmoji}</span>}
                            </>
                          )}
                        </button>
                      )}

                      {copiedMsgId === msg.id && (
                        <span className="absolute -top-6 right-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-color)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] shadow-sm">
                          Copied
                        </span>
                      )}
                    </div>

                    {/* Desktop hover controls on right of stranger message */}
                    {!isMe && !isDisconnected && (
                      <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReactionBar(msg.id, e.currentTarget.closest('.group'));
                          }}
                          aria-label="React"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                        >
                          <SmilePlus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectReply(msg)}
                          aria-label="Reply"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                        >
                          <CornerUpLeft className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tiny "Seen" / status ONLY under the LAST message sent by the user */}
                  {idx === lastMyMsgIndex && (
                    <div
                      className={`${
                        hasReactions ? 'mt-3.5' : 'mt-1'
                      } pr-1 flex items-center justify-end gap-1 text-[11px] font-medium text-[var(--text-muted)]`}
                    >
                      {msg.status === 'seen' && <span>Seen</span>}
                      {msg.status === 'delivered' && (
                        <CheckCheck className="w-3.5 h-3.5" aria-label="Delivered" />
                      )}
                      {msg.status === 'sent' && (
                        <Check className="w-3.5 h-3.5" aria-label="Sent" />
                      )}
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })}

          {/* Typing Indicator */}
          {partnerTyping && !isDisconnected && (
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] pl-2 pt-3 pb-1">
              <span>Typing</span>
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span
                  className="w-1.5 h-1.5 rounded-full animate-typing-dot"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full animate-typing-dot"
                  style={{ backgroundColor: 'var(--accent)', animationDelay: '160ms' }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full animate-typing-dot"
                  style={{ backgroundColor: 'var(--accent)', animationDelay: '320ms' }}
                />
              </span>
            </div>
          )}

          {/* Disconnected Prompt */}
          {isDisconnected && (
            <div className="mx-auto max-w-xs rounded-3xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 text-center space-y-3 my-4 shadow-sm">
              <p className="text-sm font-semibold">
                {partnerLeftReason === 'next' ? 'Stranger skipped' : 'Stranger disconnected'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onNext}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] px-5 text-sm font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Next</span>
                </button>
                <button
                  type="button"
                  onClick={onLeave}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <span>Leave</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Floating "New messages" button */}
        {!isAtBottom && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-on)] px-4 py-2 text-xs font-semibold shadow-lg transition-colors cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>{unreadCount > 0 ? `${unreadCount} new` : 'Latest'}</span>
          </button>
        )}
      </div>

      {/* Compact Warning Banner */}
      {(moderationWarning || rateLimitWarning) && (
        <div className="shrink-0 mx-auto w-full max-w-3xl px-3 sm:px-5 pb-2">
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-700 dark:text-amber-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="truncate font-medium">
                {moderationWarning?.message || rateLimitWarning}
                {moderationWarning?.strikes !== undefined
                  ? ` (${moderationWarning.strikes}/${moderationWarning.maxStrikes ?? 3})`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismissWarning}
              aria-label="Dismiss"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full hover:bg-amber-500/20 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Keyboard-Safe Input Composer */}
      <div className="shrink-0 border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-3 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-3xl space-y-2">
          {replyTarget && !isDisconnected && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[var(--accent-text)]">
                  {replyTarget.sender === 'me' ? 'You' : 'Stranger'}
                </span>
                <p className="truncate text-[var(--text-secondary)]">{replyTarget.text}</p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <div className="relative flex-1">
              <textarea
                ref={inputRef}
                rows={1}
                value={inputText}
                disabled={isDisconnected}
                maxLength={500}
                onChange={handleInputChange}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitMessage();
                  } else if (e.key === 'Escape' && replyTarget) {
                    setReplyTarget(null);
                  }
                }}
                placeholder={isDisconnected ? 'Ended' : 'Message...'}
                className="w-full min-h-[46px] max-h-[120px] resize-none rounded-3xl border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-3 pr-14 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-50"
              />
              <span
                className={`pointer-events-none absolute right-3.5 bottom-3 text-[10px] font-mono-tabular ${
                  inputText.length >= 480
                    ? 'text-rose-500'
                    : inputText.length >= 400
                      ? 'text-amber-500'
                      : 'text-[var(--text-muted)]'
                }`}
              >
                {inputText.length}/500
              </span>
            </div>

            <button
              type="button"
              disabled={isDisconnected || inputText.trim().length === 0}
              onClick={submitMessage}
              aria-label="Send"
              className="min-h-[46px] min-w-[48px] flex items-center justify-center rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] px-3.5 disabled:opacity-40 active:scale-95 transition-all shrink-0 cursor-pointer"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Minimal Report & Block Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Report</h2>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                aria-label="Close"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {REPORT_REASONS.map((item) => {
                const selected = selectedReportReason === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setSelectedReportReason(item.value)}
                    className={`min-h-[46px] rounded-2xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-rose-500 bg-rose-500/15 text-rose-500'
                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowReportModal(false);
                  onReport(selectedReportReason);
                }}
                className="w-full min-h-[48px] rounded-full bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-500 transition-colors cursor-pointer"
              >
                Report & Disconnect
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowReportModal(false);
                  onBlock();
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <Ban className="w-4 h-4" />
                <span>Block only</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
