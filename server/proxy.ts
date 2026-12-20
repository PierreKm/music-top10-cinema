import type { Context } from 'hono';
import { BROWSER_UA } from './providers/urlUtils.js';

const ALLOWED_HOST_SUFFIXES = [
  'music.126.net',
  '126.net',
  '163.com',
  'gtimg.cn',
  'y.qq.com',
  'qqmusic.qq.com',
  'stream.qqmusic.qq.com',
  'mzstatic.com',
  'apple.com',
  'itunes.apple.com',
];

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB safety cap

function isIpLiteral(hostname: string): boolean {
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

export function isAllowedMediaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (isIpLiteral(host)) return null;
    const allowed = ALLOWED_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
    if (!allowed) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchAllowedWithRedirects(
  initialUrl: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
  maxHops = 3,
): Promise<Response | null> {
  let currentUrl: URL = initialUrl;
  for (let hop = 0; hop <= maxHops; hop++) {
    const res = await fetch(currentUrl.toString(), {
      headers,
      redirect: 'manual',
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return null;
      const nextSafe = isAllowedMediaUrl(new URL(loc, currentUrl).toString());
      if (!nextSafe) return null;
      currentUrl = nextSafe;
      continue;
    }
    return res;
  }
  return null;
}

export async function handleImageProxy(c: Context): Promise<Response> {
  const target = c.req.query('url') || '';
  const safeUrl = isAllowedMediaUrl(target);
  if (!safeUrl) {
    return c.json({ error: 'Forbidden media host' }, 403);
  }

  const referer = safeUrl.hostname.includes('126.net') || safeUrl.hostname.includes('163.com')
    ? 'https://music.163.com/'
    : safeUrl.hostname.includes('gtimg.cn') || safeUrl.hostname.includes('qq.com')
      ? 'https://y.qq.com/'
      : 'https://music.apple.com/';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetchAllowedWithRedirects(
      safeUrl,
      {
        'User-Agent': BROWSER_UA,
        Referer: referer,
      },
      controller.signal,
    );
    if (!res) {
      return c.json({ error: 'Blocked redirect host' }, 403);
    }
    if (!res.ok) {
      return c.json({ error: `Upstream image error: ${res.status}` }, 502);
    }
    const contentType = (res.headers.get('content-type') || 'image/jpeg').toLowerCase();
    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
      return c.json({ error: 'Unsupported media content type' }, 415);
    }
    const declaredLen = Number(res.headers.get('content-length') || '0');
    if (declaredLen > MAX_IMAGE_BYTES) {
      return c.json({ error: 'Image too large' }, 413);
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      return c.json({ error: 'Image too large' }, 413);
    }
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Image fetch failed' }, 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function handleAudioProxy(c: Context): Promise<Response> {
  const target = c.req.query('url') || '';
  const safeUrl = isAllowedMediaUrl(target);
  if (!safeUrl) {
    return c.json({ error: 'Forbidden audio host' }, 403);
  }

  const headers: Record<string, string> = {
    'User-Agent': BROWSER_UA,
  };
  if (safeUrl.hostname.includes('163.com') || safeUrl.hostname.includes('126.net')) {
    headers.Referer = 'https://music.163.com/';
  }
  const rangeHeader = c.req.header('range');
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetchAllowedWithRedirects(safeUrl, headers, controller.signal);
      if (!res) {
        clearTimeout(timer);
        return c.json({ error: 'Blocked redirect host' }, 403);
      }
      if (!res.ok && res.status !== 206) {
        clearTimeout(timer);
        return c.json({ error: `Upstream audio error: ${res.status}` }, 502);
      }
      const rawContentType = (res.headers.get('content-type') || '').toLowerCase();
      if (
        rawContentType &&
        !rawContentType.startsWith('audio/') &&
        !rawContentType.startsWith('video/mp4') &&
        !rawContentType.startsWith('application/octet-stream')
      ) {
        clearTimeout(timer);
        return c.json({ error: 'Unsupported audio content type' }, 415);
      }
      const outHeaders = new Headers();
      outHeaders.set('Access-Control-Allow-Origin', '*');
      outHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');
      outHeaders.set('X-Content-Type-Options', 'nosniff');
      outHeaders.set('Cache-Control', 'public, max-age=3600');
      const copyHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
      for (const key of copyHeaders) {
        const val = res.headers.get(key);
        if (val) outHeaders.set(key, val);
      }
      if (!outHeaders.has('content-type')) {
        outHeaders.set('content-type', 'audio/mp4');
      }
      clearTimeout(timer);
      return new Response(res.body, {
        status: res.status === 206 ? 206 : 200,
        headers: outHeaders,
      });
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt === 1) break;
    }
  }
  return c.json({ error: lastErr instanceof Error ? lastErr.message : 'Audio fetch failed' }, 502);
}
