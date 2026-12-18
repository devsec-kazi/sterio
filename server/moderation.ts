import { storage } from './storage.ts';

/**
 * Server-side text sanitization and content moderation engine.
 * Blocks:
 * 1. URLs, disguised links, TLDs, "dot com", messaging handles (Telegram, WhatsApp, IG, FB)
 * 2. Phone numbers (including Bangla digits ০-৯ and spaced/dashed numbers) & email addresses
 * 3. Abusive words in English, Bangla (Bengali script), and Banglish with normalization
 */

const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const LEET_MAP: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '$': 's',
  '5': 's',
  '3': 'e',
  '7': 't',
  '8': 'b',
  '+': 't',
};

const BLOCKED_TLDS = [
  'com',
  'net',
  'org',
  'xyz',
  'io',
  'me',
  'bd',
  'app',
  'co',
  'info',
  'biz',
  'tv',
  'gg',
  'ly',
  'tk',
  'ml',
  'ga',
  'cf',
  'dev',
  'ai',
  'site',
  'online',
  'live',
  'club',
  'top',
  'shop',
  'pro',
  'uk',
  'in',
  'us',
  'ca',
  'pk',
  'edu',
  'gov',
];

const SOCIAL_KEYWORDS = [
  'telegram',
  'whatsapp',
  'whatsap',
  'watsapp',
  'instagram',
  'insta',
  'facebook',
  'snapchat',
  'discord',
  'signal',
  'viber',
  'imo',
  'tiktok',
  'youtube',
  'onlyfans',
  'tme',
  'wame',
  'fbme',
  'igme',
  'tinyurl',
  'bitly',
];

/**
 * Strip invisible zero-width characters & normalize control chars while preserving
 * legitimate Unicode text (including Bengali script) and newlines.
 */
export function sanitizeMessageText(input: unknown, maxLen = 500): string {
  if (typeof input !== 'string') return '';
  // Remove zero-width / bidirectional override / control characters except \n and \t
  const cleaned = input
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();

  return cleaned.slice(0, maxLen);
}

/**
 * Converts Bangla and full-width digits to ASCII digits for phone detection.
 */
function normalizeDigits(text: string): string {
  return text.replace(/[০-৯]/g, (ch) => BANGLA_DIGITS[ch] ?? ch);
}

/**
 * Collapse consecutive repeated characters (e.g. "fuuuuck" -> "fuck")
 */
function collapseRepeats(text: string): string {
  return text.replace(/(.)\1+/gu, '$1');
}

/**
 * Normalize text for abusive-word & obfuscated-link matching:
 * - NFKC + strip invisible chars
 * - lowercase
 * - map leetspeak (@->a, 0->o, 1->i, $->s, etc.)
 * - strip spaces/dots/symbols between letters
 * - collapse repeated letters
 */
function normalizeForProfanity(text: string): {
  tokenized: string;
  squashed: string;
} {
  const lowered = text
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .toLowerCase();

  const mapped = lowered
    .split('')
    .map((ch) => LEET_MAP[ch] ?? ch)
    .join('');

  // Keep spaces in tokenized form so short words can match word boundaries safely
  const tokenized = mapped
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((tok) => collapseRepeats(tok))
    .join(' ');

  // Squashed form removes all spaces/symbols to catch "f u c k" or "f.u.c.k"
  const squashed = collapseRepeats(mapped.replace(/[^\p{L}\p{M}\p{N}]/gu, ''));

  return { tokenized, squashed };
}

function containsLinkOrSocialHandle(text: string): boolean {
  const lower = text.toLowerCase();

  // 1. Direct URL schemes, www, short links
  if (/(https?:\/\/|ftp:\/\/|www\.)/i.test(lower)) {
    return true;
  }

  // 2. Domain with dot + TLD (allowing spaces around the dot like "example . com")
  const tldGroup = BLOCKED_TLDS.join('|');
  const spacedDomainRegex = new RegExp(
    `[a-z0-9-]{2,}\\s*(?:\\.|dot|\\[dot\\]|\\(dot\\))\\s*(?:${tldGroup})(?:\\b|\\/|\\?|#|$)`,
    'i'
  );
  if (spacedDomainRegex.test(lower)) {
    return true;
  }

  // 3. Written forms like "dot com", "d o t c o m", "t . me"
  const squashedAlpha = lower.replace(/[^a-z0-9]/g, '');
  for (const tld of ['com', 'net', 'org', 'xyz', 'io', 'bd', 'app']) {
    if (squashedAlpha.includes(`dot${tld}`)) {
      return true;
    }
  }
  if (/\b(?:t|wa|fb|ig)\s*\.\s*me\b/i.test(lower)) {
    return true;
  }
  if (squashedAlpha.includes('tme/') || squashedAlpha.includes('wame/')) {
    return true;
  }

  // 4. @handle mentions (like @myhandle)
  if (/(^|\s)@[a-z0-9_.]{3,30}\b/i.test(lower)) {
    return true;
  }

  // 5. Messaging / social platform keywords (including spaced/obfuscated forms)
  for (const kw of SOCIAL_KEYWORDS) {
    // Check whole word in normal text
    const wordRegex = new RegExp(`\\b${kw}\\b`, 'i');
    if (wordRegex.test(lower)) return true;
    // Check spaced-out obfuscation (e.g. "t e l e g r a m" or "w.h.a.t.s.a.p.p")
    if (kw.length >= 5 && squashedAlpha.includes(kw)) {
      return true;
    }
  }

  return false;
}

function containsPhoneOrEmail(text: string): boolean {
  const normalized = normalizeDigits(text);
  const lower = normalized.toLowerCase();

  // 1. Standard or mildly obfuscated email addresses
  if (
    /[a-z0-9._%+-]+\s*(?:@|\(at\)|\[at\])\s*[a-z0-9.-]+\s*(?:\.|dot|\(dot\)|\[dot\])\s*[a-z]{2,}/i.test(
      lower
    )
  ) {
    return true;
  }

  // 2. Common email providers written out
  if (/(gmail|yahoo|outlook|hotmail|protonmail)\s*(?:\.|dot)?\s*(?:com|net|org)/i.test(lower)) {
    return true;
  }

  // 3. Phone numbers: sequences of 7 to 15 digits separated by spaces, dashes, dots, parens
  const phoneGroups = normalized.match(/(?:\+?\d[\d\s.\-()]{5,}\d)/g);
  if (phoneGroups) {
    for (const candidate of phoneGroups) {
      const digitsOnly = candidate.replace(/\D/g, '');
      if (digitsOnly.length >= 7 && digitsOnly.length <= 16) {
        return true;
      }
    }
  }

  // 4. Spaced/separated digit sequences hidden with letters/symbols (7+ total digits in a short window)
  const strippedToDigits = normalized.replace(/[^\d]/g, '');
  if (strippedToDigits.length >= 8 && /^\+?[\d\s\-._,()]+$/.test(normalized.trim())) {
    return true;
  }

  return false;
}

function containsAbusiveWord(text: string): boolean {
  const badWords = storage.getBadWords();
  if (badWords.length === 0) return false;

  const { tokenized, squashed } = normalizeForProfanity(text);
  const tokens = tokenized.split(' ').filter(Boolean);

  for (const rawWord of badWords) {
    const { tokenized: normWord, squashed: squashedWord } = normalizeForProfanity(rawWord);
    if (!squashedWord) continue;

    // Exact token match
    if (tokens.includes(normWord)) {
      return true;
    }

    // For multi-word phrases, check phrase inclusion in tokenized string
    if (normWord.includes(' ') && tokenized.includes(normWord)) {
      return true;
    }

    // Substring match on squashed form for words >= 4 chars (catches "f u c k", "b0kach0da", etc.)
    // Uses >= 4 chars to avoid false positives on harmless words containing 2-3 letter substrings.
    if (squashedWord.length >= 4 && squashed.includes(squashedWord)) {
      return true;
    }

    // Also check Bengali script directly (in case Bengali combining marks differ slightly)
    if (/[\u0980-\u09FF]/.test(rawWord) && text.toLowerCase().includes(rawWord.toLowerCase())) {
      return true;
    }
  }

  return false;
}

export interface ModerationResult {
  allowed: boolean;
  reason?: 'link' | 'contact' | 'abusive' | 'empty' | 'length';
  sanitizedText: string;
}

export function moderateText(rawText: unknown, maxLen = 500): ModerationResult {
  if (typeof rawText !== 'string') {
    return { allowed: false, reason: 'empty', sanitizedText: '' };
  }

  const sanitized = sanitizeMessageText(rawText, maxLen + 50);
  if (!sanitized) {
    return { allowed: false, reason: 'empty', sanitizedText: '' };
  }

  if (sanitized.length > maxLen) {
    return {
      allowed: false,
      reason: 'length',
      sanitizedText: sanitized.slice(0, maxLen),
    };
  }

  if (containsLinkOrSocialHandle(sanitized)) {
    return { allowed: false, reason: 'link', sanitizedText: sanitized };
  }

  if (containsPhoneOrEmail(sanitized)) {
    return { allowed: false, reason: 'contact', sanitizedText: sanitized };
  }

  if (containsAbusiveWord(sanitized)) {
    return { allowed: false, reason: 'abusive', sanitizedText: sanitized };
  }

  return { allowed: true, sanitizedText: sanitized };
}

export const BLOCKED_WARNING_MESSAGE =
  'Links, abusive words and personal contact details are not allowed.';
