import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { BanRecord, ReportRecord, StrikeRecord } from './types.ts';

/**
 * File-backed JSON persistence for bans, reports, word list, and optional
 * first-run admin credential hash. Uses atomic write-temp-and-rename so data
 * files cannot be corrupted on crash. Can be swapped for SQLite/Postgres later.
 */

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BANS_FILE = path.join(DATA_DIR, 'bans.json');
const REPORTS_FILE = path.join(DATA_DIR, 'reports.json');
const WORDLIST_FILE = path.join(DATA_DIR, 'wordlist.json');
const ADMIN_FILE = path.join(DATA_DIR, 'admin.json');

/**
 * Starter abusive word list covering English, Bangla (Bengali script),
 * and Banglish (Bangla written in Latin script).
 * Admins can add or remove words at runtime from /admin.
 */
const STARTER_BAD_WORDS: string[] = [
  // English abusive & explicit terms
  'fuck',
  'fucker',
  'fucking',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'bitches',
  'asshole',
  'bastard',
  'cunt',
  'dickhead',
  'slut',
  'whore',
  'rape',
  'rapist',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'pedophile',
  'pedo',
  'nudes',
  'sendnudes',
  'sexting',
  'horny',
  'blowjob',
  'handjob',
  'porn',
  'pornhub',
  'xvideos',
  'xnxx',
  'onlyfans',
  'kys',
  'kill yourself',

  // Bangla (Bengali script) abusive terms
  'মাদারচোদ',
  'বাইনচোদ',
  'ভোদাই',
  'চুদা',
  'চুদ',
  'মাগী',
  'খানকি',
  'খানকির',
  'বেশ্যা',
  'কুত্তার বাচ্চা',
  'শুয়োরের বাচ্চা',
  'হারামজাদা',
  'বোকাচোদা',
  'ধোন',
  'পোঁদ',
  'চোদা',
  'রান্ডি',
  'শালী',
  'কুত্তা',

  // Banglish (Bangla written in English letters) abusive terms
  'madarchod',
  'madarchud',
  'bainchod',
  'bhainchod',
  'bokachoda',
  'bokachuda',
  'khanki',
  'khankir',
  'khankirpola',
  'magi',
  'magirpola',
  'beshya',
  'besha',
  'chuda',
  'chudi',
  'chud',
  'choda',
  'chod',
  'bhodai',
  'vodai',
  'haramjada',
  'haramzada',
  'kuttarbaccha',
  'kuttarbacha',
  'suorerbaccha',
  'randi',
  'dhon',
  'gud',
  'chut',
  'chutiya',
  'behenchod',
  'bhenchod',
  'gaand',
  'gandu',
  'lawda',
  'lauda',
];

interface AdminStore {
  passwordHash: string | null;
  claimedAt: number | null;
}

class StorageService {
  private bans: BanRecord[] = [];
  private reports: ReportRecord[] = [];
  private badWords: string[] = [];
  private strikes = new Map<string, StrikeRecord>();
  private adminStore: AdminStore = { passwordHash: null, claimedAt: null };

  constructor() {
    this.ensureDataDir();
    this.loadAll();
  }

  private ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private readJsonFile<T>(filePath: string, fallback: T): T {
    try {
      if (!fs.existsSync(filePath)) {
        this.writeJsonFile(filePath, fallback);
        return fallback;
      }
      const raw = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJsonFile<T>(filePath: string, data: T): void {
    this.ensureDataDir();
    const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  private loadAll() {
    this.bans = this.readJsonFile<BanRecord[]>(BANS_FILE, []);
    this.reports = this.readJsonFile<ReportRecord[]>(REPORTS_FILE, []);
    this.badWords = this.readJsonFile<string[]>(WORDLIST_FILE, STARTER_BAD_WORDS);
    this.adminStore = this.readJsonFile<AdminStore>(ADMIN_FILE, {
      passwordHash: null,
      claimedAt: null,
    });
  }

  // ---- Word list management ----

  getBadWords(): string[] {
    return [...this.badWords];
  }

  addBadWords(words: string[]): string[] {
    const existing = new Set(this.badWords.map((w) => w.toLowerCase()));
    let changed = false;
    for (const raw of words) {
      const cleaned = raw.trim().toLowerCase();
      if (cleaned.length >= 2 && !existing.has(cleaned)) {
        this.badWords.push(cleaned);
        existing.add(cleaned);
        changed = true;
      }
    }
    if (changed) {
      this.writeJsonFile(WORDLIST_FILE, this.badWords);
    }
    return this.getBadWords();
  }

  removeBadWord(word: string): string[] {
    const target = word.trim().toLowerCase();
    const next = this.badWords.filter((w) => w.toLowerCase() !== target);
    if (next.length !== this.badWords.length) {
      this.badWords = next;
      this.writeJsonFile(WORDLIST_FILE, this.badWords);
    }
    return this.getBadWords();
  }

  // ---- Bans & Strike escalation ----

  private purgeExpiredBans(): void {
    const now = Date.now();
    const active = this.bans.filter((b) => b.expiresAt === null || b.expiresAt > now);
    if (active.length !== this.bans.length) {
      this.bans = active;
      this.writeJsonFile(BANS_FILE, this.bans);
    }
  }

  getActiveBans(): BanRecord[] {
    this.purgeExpiredBans();
    return [...this.bans].sort((a, b) => b.createdAt - a.createdAt);
  }

  findActiveBan(ip: string, deviceId?: string): BanRecord | null {
    this.purgeExpiredBans();
    for (const ban of this.bans) {
      if (ban.ip && ban.ip === ip) return ban;
      if (deviceId && ban.deviceId && ban.deviceId === deviceId) return ban;
    }
    return null;
  }

  createBan(params: {
    ip?: string;
    deviceId?: string;
    reason: string;
    durationMinutes: number | null; // null = permanent
    strikeLevel?: number;
    createdBy: 'system' | 'admin';
  }): BanRecord {
    const now = Date.now();
    const expiresAt =
      params.durationMinutes === null ? null : now + params.durationMinutes * 60 * 1000;

    // Remove existing overlapping bans for same IP/deviceId before adding updated ban
    this.bans = this.bans.filter((b) => {
      if (params.ip && b.ip === params.ip) return false;
      if (params.deviceId && b.deviceId === params.deviceId) return false;
      return true;
    });

    const record: BanRecord = {
      id: crypto.randomUUID(),
      ip: params.ip?.trim() || undefined,
      deviceId: params.deviceId?.trim() || undefined,
      reason: params.reason.slice(0, 200),
      createdAt: now,
      expiresAt,
      strikeLevel: params.strikeLevel ?? 1,
      createdBy: params.createdBy,
    };

    this.bans.push(record);
    this.writeJsonFile(BANS_FILE, this.bans);
    return record;
  }

  removeBan(id: string): boolean {
    const before = this.bans.length;
    this.bans = this.bans.filter((b) => b.id !== id);
    if (this.bans.length !== before) {
      this.writeJsonFile(BANS_FILE, this.bans);
      return true;
    }
    return false;
  }

  /**
   * Records a moderation strike for a user (keyed by IP + deviceId).
   * 3 blocked messages -> 30-minute ban.
   * Repeat offender escalation: 2nd ban -> 24 hours; 3rd+ ban -> permanent.
   */
  recordStrike(ip: string, deviceId: string): {
    strikes: number;
    banTriggered: BanRecord | null;
  } {
    const key = `${ip}::${deviceId}`;
    const existing = this.strikes.get(key) ?? {
      count: 0,
      banHistoryCount: 0,
      lastViolationAt: 0,
    };

    existing.count += 1;
    existing.lastViolationAt = Date.now();

    if (existing.count >= 3) {
      existing.count = 0;
      existing.banHistoryCount += 1;

      let durationMinutes: number | null = 30; // 1st ban: 30 minutes
      if (existing.banHistoryCount === 2) {
        durationMinutes = 60 * 24; // 2nd ban: 24 hours
      } else if (existing.banHistoryCount >= 3) {
        durationMinutes = null; // 3rd+ ban: permanent
      }

      this.strikes.set(key, existing);

      const ban = this.createBan({
        ip,
        deviceId,
        reason:
          durationMinutes === null
            ? 'Permanent ban due to repeated safety violations.'
            : `Temporary ban (${durationMinutes === 30 ? '30 minutes' : '24 hours'}) after 3 blocked messages.`,
        durationMinutes,
        strikeLevel: existing.banHistoryCount,
        createdBy: 'system',
      });

      return { strikes: 3, banTriggered: ban };
    }

    this.strikes.set(key, existing);
    return { strikes: existing.count, banTriggered: null };
  }

  // ---- Reports ----

  getReports(): ReportRecord[] {
    return [...this.reports].sort((a, b) => b.createdAt - a.createdAt);
  }

  addReport(report: Omit<ReportRecord, 'id' | 'createdAt' | 'status'>): ReportRecord {
    const record: ReportRecord = {
      ...report,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      status: 'open',
    };
    this.reports.unshift(record);
    // Cap stored reports to 500 recent entries to prevent unbounded disk growth
    if (this.reports.length > 500) {
      this.reports = this.reports.slice(0, 500);
    }
    this.writeJsonFile(REPORTS_FILE, this.reports);
    return record;
  }

  updateReportStatus(id: string, status: ReportRecord['status']): ReportRecord | null {
    const found = this.reports.find((r) => r.id === id);
    if (!found) return null;
    found.status = status;
    this.writeJsonFile(REPORTS_FILE, this.reports);
    return found;
  }

  // ---- Admin Auth (env override or first-run scrypt claim) ----

  hasConfiguredAdminSecret(): boolean {
    const envPass = process.env.ADMIN_PASSWORD?.trim();
    return Boolean((envPass && envPass.length > 0) || this.adminStore.passwordHash);
  }

  isUsingEnvAdminPassword(): boolean {
    const envPass = process.env.ADMIN_PASSWORD?.trim();
    return Boolean(envPass && envPass.length > 0);
  }

  claimAdminPassword(password: string): boolean {
    if (this.isUsingEnvAdminPassword() || this.adminStore.passwordHash) {
      return false;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    this.adminStore = {
      passwordHash: `${salt}:${derived}`,
      claimedAt: Date.now(),
    };
    this.writeJsonFile(ADMIN_FILE, this.adminStore);
    return true;
  }

  verifyAdminPassword(candidate: string): boolean {
    const envPass = process.env.ADMIN_PASSWORD?.trim();
    if (envPass && envPass.length > 0) {
      const a = Buffer.from(candidate);
      const b = Buffer.from(envPass);
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    }

    if (!this.adminStore.passwordHash) return false;
    const [salt, expectedHex] = this.adminStore.passwordHash.split(':');
    if (!salt || !expectedHex) return false;
    const derived = crypto.scryptSync(candidate, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
}

export const storage = new StorageService();
