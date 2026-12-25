import dns from 'node:dns/promises';
import net from 'node:net';

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_PLAYLIST_HOST_SUFFIXES = [
  '163.com',
  '163cn.tv',
  '126.net',
  'qq.com',
  'apple.com',
  'apple.co',
];

const DNS_CACHE_TTL_MS = 5 * 60_000;
const DNS_CACHE_MAX_ENTRIES = 512;
const publicHostCache = new Map<string, { ok: boolean; expiresAt: number }>();

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    /^\d{1,3}(\.\d{1,3}){3}$/.test(lower) ||
    lower.includes(':') ||
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  );
}

function isPrivateOrReservedIpv4(ipv4: string): boolean {
  const parts = ipv4.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  // Note: intentionally do NOT block 198.18.0.0/15 (RFC 2544) because local proxy TUN
  // fake-ip mode resolves external public domains into 198.18.0.0/15.
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!cleaned) return true;

  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(cleaned);
  }
  if (ipVersion !== 6) {
    return true;
  }

  // Handle IPv4-mapped IPv6 dotted form: ::ffff:a.b.c.d
  const mappedDotted = cleaned.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mappedDotted) {
    return isPrivateOrReservedIpv4(mappedDotted[1]);
  }
  // Handle IPv4-mapped IPv6 hex form: ::ffff:xxxx:xxxx
  const mappedHex = cleaned.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateOrReservedIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
  }

  if (cleaned === '::' || cleaned === '::1') return true;
  if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // fc00::/7 ULA
  if (
    cleaned.startsWith('fe8') ||
    cleaned.startsWith('fe9') ||
    cleaned.startsWith('fea') ||
    cleaned.startsWith('feb')
  ) {
    return true; // fe80::/10 link-local
  }
  if (cleaned.startsWith('ff')) return true; // ff00::/8 multicast
  return false;
}

export async function assertPublicHost(hostname: string): Promise<boolean> {
  const host = hostname.trim().toLowerCase();
  if (!host || isBlockedHostname(host)) return false;

  const now = Date.now();
  const cached = publicHostCache.get(host);
  if (cached && cached.expiresAt > now) {
    return cached.ok;
  }

  try {
    const addresses = await dns.lookup(host, { all: true });
    if (!Array.isArray(addresses) || addresses.length === 0) {
      return false;
    }
    const ok = addresses.every((addr) => !isPrivateOrReservedIp(addr.address));
    if (publicHostCache.size >= DNS_CACHE_MAX_ENTRIES) {
      for (const [k, v] of publicHostCache.entries()) {
        if (v.expiresAt <= now) publicHostCache.delete(k);
      }
      if (publicHostCache.size >= DNS_CACHE_MAX_ENTRIES) {
        const oldestKey = publicHostCache.keys().next().value;
        if (oldestKey !== undefined) publicHostCache.delete(oldestKey);
      }
    }
    publicHostCache.set(host, { ok, expiresAt: now + DNS_CACHE_TTL_MS });
    return ok;
  } catch {
    // Do not cache transient DNS failures
    return false;
  }
}

export function isSafePlaylistUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;
    const host = parsed.hostname.toLowerCase();
    if (isBlockedHostname(host)) return null;
    const allowed = ALLOWED_PLAYLIST_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
    if (!allowed) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractFirstUrl(rawInput: string): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  if (match) {
    return match[0].replace(/[),.;!?，。；！？》】」』]+$/g, '');
  }
  // Allow bare domain paste like music.163.com/...
  const bareMatch = trimmed.match(
    /\b((?:y\.music\.163\.com|music\.163\.com|163cn\.tv|y\.qq\.com|i\.y\.qq\.com|c6\.y\.qq\.com|music\.apple\.com)\/[^\s"'<>]+)/i,
  );
  if (bareMatch) {
    return `https://${bareMatch[1].replace(/[),.;!?，。；！？》】」』]+$/g, '')}`;
  }
  return null;
}

export async function resolveFinalUrl(url: string, maxHops = 5): Promise<string> {
  const initialSafe = isSafePlaylistUrl(url);
  if (!initialSafe) return url;
  let current = initialSafe.toString();
  for (let i = 0; i < maxHops; i++) {
    const safe = isSafePlaylistUrl(current);
    if (!safe || !(await assertPublicHost(safe.hostname))) break;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status >= 300 && res.status < 400) {
        res.body?.cancel().catch(() => {});
        const loc = res.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, current).toString();
        if (!isSafePlaylistUrl(nextUrl)) break;
        current = nextUrl;
        continue;
      }
      res.body?.cancel().catch(() => {});
      return res.url && isSafePlaylistUrl(res.url) ? res.url : current;
    } catch {
      break;
    }
  }
  return current;
}

export function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/feat\.?|ft\.?/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
