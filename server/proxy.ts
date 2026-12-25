import crypto from 'node:crypto';
import type { Context } from 'hono';
import { assertPublicHost, BROWSER_UA } from './providers/urlUtils.js';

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
const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB safety cap
const IMAGE_CACHE_MAX_ENTRIES = 64;
const IMAGE_CACHE_MAX_BYTES = 20 * 1024 * 1024; // 20 MB total in-memory LRU cache
const IMAGE_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const SAFE_RANGE_HEADER_RE = /^bytes=\d*-\d*$/i;

interface CachedImageEntry {
  buffer: Buffer;
  contentType: string;
  etag: string;
  expiresAt: number;
}

type ImageFetchResult = CachedImageEntry | { status: number; error: string };

const imageCache = new Map<string, CachedImageEntry>();
let imageCacheBytes = 0;
const inflightImageFetches = new Map<string, Promise<ImageFetchResult>>();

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
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;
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

function getCachedImage(key: string): CachedImageEntry | null {
  const entry = imageCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    imageCache.delete(key);
    imageCacheBytes = Math.max(0, imageCacheBytes - entry.buffer.byteLength);
    return null;
  }
  // Refresh LRU recency
  imageCache.delete(key);
  imageCache.set(key, entry);
  return entry;
}

function setCachedImage(key: string, entry: CachedImageEntry): void {
  const size = entry.buffer.byteLength;
  if (size > IMAGE_CACHE_MAX_BYTES / 2) return;

  const existing = imageCache.get(key);
  if (existing) {
    imageCache.delete(key);
    imageCacheBytes = Math.max(0, imageCacheBytes - existing.buffer.byteLength);
  }

  const now = Date.now();
  for (const [k, v] of imageCache.entries()) {
    if (v.expiresAt <= now) {
      imageCache.delete(k);
      imageCacheBytes = Math.max(0, imageCacheBytes - v.buffer.byteLength);
    }
  }

  while (
    imageCache.size >= IMAGE_CACHE_MAX_ENTRIES ||
    imageCacheBytes + size > IMAGE_CACHE_MAX_BYTES
  ) {
    const oldestKey = imageCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = imageCache.get(oldestKey);
    imageCache.delete(oldestKey);
    if (oldest) {
      imageCacheBytes = Math.max(0, imageCacheBytes - oldest.buffer.byteLength);
    }
  }

  imageCache.set(key, entry);
  imageCacheBytes += size;
}

function etagMatches(headerValue: string | undefined, etag: string): boolean {
  if (!headerValue) return false;
  const trimmed = headerValue.trim();
  if (trimmed === '*') return true;
  return trimmed
    .split(',')
    .map((part) => part.trim())
    .some((part) => part === etag || part === etag.replace(/^W\//, '') || `W/${part}` === etag);
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Buffer | null> {
  if (!res.body) {
    const arr = new Uint8Array(await res.arrayBuffer());
    return arr.byteLength > maxBytes ? null : Buffer.from(arr);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, total);
  } finally {
    reader.releaseLock();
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
    if (!(await assertPublicHost(currentUrl.hostname))) return null;
    const res = await fetch(currentUrl.toString(), {
      headers,
      redirect: 'manual',
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      res.body?.cancel().catch(() => {});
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

function buildImageResponse(c: Context, entry: CachedImageEntry): Response {
  const headers: Record<string, string> = {
    'Content-Type': entry.contentType,
    ETag: entry.etag,
    'Access-Control-Allow-Origin': '*',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'public, max-age=604800, immutable',
  };
  if (etagMatches(c.req.header('if-none-match'), entry.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(new Uint8Array(entry.buffer), {
    status: 200,
    headers,
  });
}

async function fetchAndCacheImage(safeUrl: URL): Promise<ImageFetchResult> {
  const referer =
    safeUrl.hostname.includes('126.net') || safeUrl.hostname.includes('163.com')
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
      return { status: 403, error: 'Blocked redirect host' };
    }
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return { status: 502, error: `Upstream image error: ${res.status}` };
    }
    const contentType = (res.headers.get('content-type') || 'image/jpeg').toLowerCase();
    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
      res.body?.cancel().catch(() => {});
      return { status: 415, error: 'Unsupported media content type' };
    }
    const declaredLen = Number(res.headers.get('content-length') || '0');
    if (declaredLen > MAX_IMAGE_BYTES) {
      res.body?.cancel().catch(() => {});
      return { status: 413, error: 'Image too large' };
    }
    const buffer = await readResponseWithLimit(res, MAX_IMAGE_BYTES);
    if (!buffer) {
      return { status: 413, error: 'Image too large' };
    }
    const etag = `W/"${crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 16)}"`;
    const entry: CachedImageEntry = {
      buffer,
      contentType,
      etag,
      expiresAt: Date.now() + IMAGE_CACHE_TTL_MS,
    };
    setCachedImage(safeUrl.toString(), entry);
    return entry;
  } catch (err) {
    console.warn('[proxy/image] upstream error:', err);
    return { status: 502, error: 'Image fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleImageProxy(c: Context): Promise<Response> {
  const target = c.req.query('url') || '';
  const safeUrl = isAllowedMediaUrl(target);
  if (!safeUrl) {
    return c.json({ error: 'Forbidden media host' }, 403);
  }

  const cacheKey = safeUrl.toString();
  const cached = getCachedImage(cacheKey);
  if (cached) {
    return buildImageResponse(c, cached);
  }

  let promise = inflightImageFetches.get(cacheKey);
  if (!promise) {
    promise = fetchAndCacheImage(safeUrl).finally(() => {
      inflightImageFetches.delete(cacheKey);
    });
    inflightImageFetches.set(cacheKey, promise);
  }

  const result = await promise;
  if ('error' in result) {
    return c.json({ error: result.error }, result.status as 403 | 413 | 415 | 502);
  }
  return buildImageResponse(c, result);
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
  const rangeHeader = c.req.header('range')?.trim();
  if (rangeHeader && rangeHeader.length <= 64 && SAFE_RANGE_HEADER_RE.test(rangeHeader)) {
    headers.Range = rangeHeader;
  }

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
        res.body?.cancel().catch(() => {});
        clearTimeout(timer);
        return c.json({ error: `Upstream audio error: ${res.status}` }, 502);
      }
      const declaredLen = Number(res.headers.get('content-length') || '0');
      if (declaredLen > MAX_AUDIO_BYTES) {
        res.body?.cancel().catch(() => {});
        clearTimeout(timer);
        return c.json({ error: 'Audio too large' }, 413);
      }
      const rawContentType = (res.headers.get('content-type') || '').toLowerCase();
      if (
        rawContentType &&
        !rawContentType.startsWith('audio/') &&
        !rawContentType.startsWith('video/mp4') &&
        !rawContentType.startsWith('application/octet-stream')
      ) {
        res.body?.cancel().catch(() => {});
        clearTimeout(timer);
        return c.json({ error: 'Unsupported audio content type' }, 415);
      }
      const outHeaders = new Headers();
      outHeaders.set('Access-Control-Allow-Origin', '*');
      outHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');
      outHeaders.set('X-Content-Type-Options', 'nosniff');
      outHeaders.set('Content-Security-Policy', "default-src 'none'; sandbox");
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
      console.warn('[proxy/audio] upstream error:', err);
      if (attempt === 1) break;
    }
  }
  return c.json({ error: 'Audio fetch failed' }, 502);
}
