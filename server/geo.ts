import type { IncomingMessage } from 'http';
import type { GeoInfo } from './types.ts';

/**
 * IP extraction and country geolocation helper.
 * Priority:
 * 1. Cloudflare `CF-IPCountry` header (production behind Cloudflare)
 * 2. In-memory TTL cache of previous IP lookups
 * 3. Free public IP geolocation lookup (`ipwho.is` with short timeout)
 * 4. Fallback to `{ countryCode: 'XX', countryName: 'Unknown' }`
 *
 * IP addresses are NEVER sent to chat partners.
 */

const geoCache = new Map<string, { geo: GeoInfo; expiresAt: number }>();
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

const regionDisplay = new Intl.DisplayNames(['en'], { type: 'region' });

export function resolveCountryName(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper) || upper === 'XX' || upper === 'T1') {
    return 'Unknown';
  }
  try {
    return regionDisplay.of(upper) || upper;
  } catch {
    return 'Unknown';
  }
}

export function extractClientIp(req: IncomingMessage): string {
  const cfConnectingIp = req.headers['cf-connecting-ip'];
  const xForwardedFor = req.headers['x-forwarded-for'];
  const xRealIp = req.headers['x-real-ip'];

  let rawIp = '';
  if (typeof cfConnectingIp === 'string' && cfConnectingIp.trim()) {
    rawIp = cfConnectingIp.trim();
  } else if (typeof xForwardedFor === 'string' && xForwardedFor.trim()) {
    rawIp = xForwardedFor.split(',')[0].trim();
  } else if (Array.isArray(xForwardedFor) && xForwardedFor.length > 0) {
    rawIp = xForwardedFor[0].split(',')[0].trim();
  } else if (typeof xRealIp === 'string' && xRealIp.trim()) {
    rawIp = xRealIp.trim();
  } else if (req.socket?.remoteAddress) {
    rawIp = req.socket.remoteAddress;
  }

  // Normalize IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (rawIp.startsWith('::ffff:')) {
    rawIp = rawIp.slice(7);
  }
  return rawIp || '127.0.0.1';
}

function isPrivateOrLocalIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) return true;
  return false;
}

export async function lookupGeoForRequest(req: IncomingMessage, ip: string): Promise<GeoInfo> {
  // 1. Cloudflare CF-IPCountry header
  const cfCountry = req.headers['cf-ipcountry'];
  if (typeof cfCountry === 'string') {
    const code = cfCountry.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
      return { countryCode: code, countryName: resolveCountryName(code) };
    }
  }

  // 2. Skip network lookup for private/loopback IPs
  if (isPrivateOrLocalIp(ip)) {
    return { countryCode: 'XX', countryName: 'Unknown' };
  }

  // 3. Check in-memory cache
  const cached = geoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.geo;
  }

  // 4. Free geolocation lookup with strict 1.5s timeout
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code,country`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        success?: boolean;
        country_code?: string;
        country?: string;
      };
      if (data.success && data.country_code && /^[A-Z]{2}$/i.test(data.country_code)) {
        const code = data.country_code.toUpperCase();
        const geo: GeoInfo = {
          countryCode: code,
          countryName: data.country || resolveCountryName(code),
        };
        geoCache.set(ip, { geo, expiresAt: Date.now() + CACHE_TTL_MS });
        return geo;
      }
    }
  } catch {
    // Silent fallback to Unknown
  }

  return { countryCode: 'XX', countryName: 'Unknown' };
}
