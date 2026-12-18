export type Gender = 'male' | 'female';
export type WantGender = 'male' | 'female' | 'anyone';
export type ReportReason = 'abuse' | 'spam' | 'sexual' | 'other';
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'seen';

export const ALLOWED_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'] as const;
export type ReactionEmoji = (typeof ALLOWED_REACTIONS)[number];

export interface PartnerInfo {
  countryCode: string;
  countryName: string;
  gender: Gender;
}

export interface ReplyTarget {
  id: string;
  text: string;
  sender: 'me' | 'stranger';
}

export interface MessageReactions {
  me?: ReactionEmoji;
  stranger?: ReactionEmoji;
}

export interface ChatMessageItem {
  id: string;
  clientMsgId?: string;
  sender: 'me' | 'stranger' | 'system';
  text: string;
  timestamp: number;
  status?: MessageStatus;
  replyTo?: ReplyTarget;
  reactions?: MessageReactions;
}

export interface BannedInfo {
  reason: string;
  expiresAt: number | null;
  permanent: boolean;
}

export interface UserPreferences {
  gender: Gender;
  wantGender: WantGender;
  interests: string[];
  agreed18: boolean;
}
