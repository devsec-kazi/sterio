/**
 * Shared TypeScript types for Stereo server modules.
 * Designed so in-memory queue/rate-limit structures can later swap to Redis.
 */

export type Gender = 'male' | 'female';
export type WantGender = 'male' | 'female' | 'anyone';
export type ReportReason = 'abuse' | 'spam' | 'sexual' | 'other';
export type MessageStatus = 'sent' | 'delivered' | 'seen';

export interface ReplyPreview {
  id: string;
  text: string;
  sender: 'me' | 'stranger';
}

export interface ChatMessage {
  id: string;
  senderSocketId: string;
  senderSessionId: string;
  text: string;
  timestamp: number;
  replyTo?: {
    id: string;
    text: string;
    senderSocketId: string;
  };
}

export interface GeoInfo {
  countryCode: string; // ISO 3166-1 alpha-2, or 'XX' when unknown
  countryName: string; // Full country name or 'Unknown'
}

export interface QueueUser {
  socketId: string;
  deviceId: string; // Persistent browser identifier used for bans
  tabId: string; // Per-tab identifier preventing self-match
  ip: string;
  geo: GeoInfo;
  gender: Gender;
  wantGender: WantGender;
  interests: string[];
  joinedAt: number;
  lastPartnerTabId: string | null;
  lastPartnerDeviceId: string | null;
}

export interface RoomParticipant {
  socketId: string;
  deviceId: string;
  tabId: string;
  ip: string;
  geo: GeoInfo;
  gender: Gender;
  wantGender: WantGender;
  interests: string[];
}

export const ALLOWED_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'] as const;
export type ReactionEmoji = (typeof ALLOWED_REACTIONS)[number];

export interface ActiveRoom {
  id: string;
  createdAt: number;
  participants: [RoomParticipant, RoomParticipant];
  /**
   * Ephemeral ring buffer of at most 20 messages kept ONLY in memory
   * during the active chat, persisted only if a user files a report.
   */
  recentMessages: ChatMessage[];
  /** Ephemeral set of message IDs in this room (for reactions) */
  messageIds: Set<string>;
  /** Ephemeral map: messageId -> (socketId -> ReactionEmoji) */
  reactions: Map<string, Map<string, ReactionEmoji>>;
}

export interface ReportMessageEvidence {
  id: string;
  senderRole: 'reporter' | 'reported';
  text: string;
  timestamp: number;
  replyToText?: string;
}

export interface ReportRecord {
  id: string;
  reason: ReportReason;
  createdAt: number;
  reporterIp: string;
  reporterDeviceId: string;
  reportedIp: string;
  reportedDeviceId: string;
  reportedCountry: string;
  reportedGender: Gender;
  status: 'open' | 'resolved' | 'dismissed';
  messages: ReportMessageEvidence[];
}

export interface BanRecord {
  id: string;
  ip?: string;
  deviceId?: string;
  reason: string;
  createdAt: number;
  expiresAt: number | null; // null = permanent ban
  strikeLevel: number;
  createdBy: 'system' | 'admin';
}

export interface StrikeRecord {
  count: number;
  banHistoryCount: number;
  lastViolationAt: number;
}

export interface LiveStats {
  onlineUsers: number;
  waitingUsers: number;
  activeChats: number;
  openReports: number;
  activeBans: number;
}
