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

export function isSafePlaylistUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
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
    if (!isSafePlaylistUrl(current)) break;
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
        const loc = res.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, current).toString();
        if (!isSafePlaylistUrl(nextUrl)) break;
        current = nextUrl;
        continue;
      }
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
