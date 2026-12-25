import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { nanoid } from 'nanoid';
import type { PaletteColors, SearchTrackResult, Top10Report, TrackItem } from '../src/types/music.js';
import { getReport, saveReport } from './db.js';
import { handleAudioProxy, handleImageProxy } from './proxy.js';
import { resolveTrackPreviews } from './previewResolver.js';
import { importApplePlaylist } from './providers/applemusic.js';
import { searchItunes } from './providers/itunes.js';
import { importNeteasePlaylist, searchNetease } from './providers/netease.js';
import { importQQPlaylist } from './providers/qqmusic.js';
import { extractFirstUrl, isSafePlaylistUrl, normalizeText, resolveFinalUrl } from './providers/urlUtils.js';

export const apiApp = new Hono().basePath('/api');

const STATIC_ALLOWED_ORIGINS = new Set([
  'https://yearintop10.site',
  'https://music-top10-cinema-production.up.railway.app',
  ...(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
]);
const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function resolveCorsOrigin(origin: string, c: Context): string | null {
  if (c.req.path.startsWith('/api/proxy/')) {
    return '*';
  }
  if (!origin) return null;
  if (STATIC_ALLOWED_ORIGINS.has(origin) || LOCAL_DEV_ORIGIN_RE.test(origin)) {
    return origin;
  }
  const host = (c.req.header('x-forwarded-host') || c.req.header('host') || '').split(',')[0].trim();
  if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
    return origin;
  }
  return null;
}

apiApp.use(
  '*',
  cors({
    origin: resolveCorsOrigin,
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Range'],
    maxAge: 600,
  }),
);

// Lightweight per-IP sliding-window rate limiter with bounded memory pruning
const RATE_BUCKETS_MAX = 4000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
let lastRatePruneAt = Date.now();

function getClientIp(c: Context): string {
  // Only trust CF-Connecting-IP when behind Cloudflare proxy (grey-cloud DNS allows client spoofing)
  if (process.env.TRUST_CF_PROXY === '1') {
    const cf = c.req.header('cf-connecting-ip');
    if (cf) return cf.trim();
  }
  const xff = c.req.header('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      // Last entry is appended by the edge proxy (resistant to client-prepended spoof headers)
      return parts[parts.length - 1];
    }
  }
  return c.req.header('x-real-ip')?.trim() || 'local';
}

function checkRateLimit(c: Context, bucket: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  if (now - lastRatePruneAt > 60_000 || rateBuckets.size >= RATE_BUCKETS_MAX) {
    lastRatePruneAt = now;
    for (const [key, entry] of rateBuckets.entries()) {
      if (entry.resetAt <= now) rateBuckets.delete(key);
    }
  }
  const key = `${bucket}:${getClientIp(c)}`;
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    while (rateBuckets.size >= RATE_BUCKETS_MAX) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      rateBuckets.delete(oldestKey);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    c.header('Retry-After', String(retryAfterSec));
    return false;
  }
  existing.count += 1;
  return true;
}

type JsonBodyResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 413; error: string };

async function readJsonBodyWithLimit<T>(c: Context, maxBytes: number): Promise<JsonBodyResult<T>> {
  const declaredLen = Number(c.req.header('content-length') || '0');
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return { ok: false, status: 413, error: '请求内容过大，请精简后重试' };
  }

  let rawBuffer: Buffer;
  const body = c.req.raw.body;
  if (!body) {
    rawBuffer = Buffer.from(await c.req.raw.arrayBuffer());
    if (rawBuffer.byteLength > maxBytes) {
      return { ok: false, status: 413, error: '请求内容过大，请精简后重试' };
    }
  } else {
    const reader = body.getReader();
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
          return { ok: false, status: 413, error: '请求内容过大，请精简后重试' };
        }
        chunks.push(value);
      }
      rawBuffer = Buffer.concat(chunks, total);
    } finally {
      reader.releaseLock();
    }
  }

  try {
    return { ok: true, data: JSON.parse(rawBuffer.toString('utf-8')) as T };
  } catch {
    return { ok: false, status: 400, error: '请求 JSON 格式无效' };
  }
}

const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const SEARCH_CACHE_MAX_ENTRIES = 200;
const searchCache = new Map<string, { tracks: SearchTrackResult[]; expiresAt: number }>();
const inflightSearches = new Map<string, Promise<SearchTrackResult[]>>();

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

function sanitizeCoverUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return trimmed.length <= 220_000 && SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : '';
  }
  if (trimmed.length > 2048) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

function sanitizePreviewUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

function sanitizePalette(raw: unknown): PaletteColors | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const clean = raw.map((c) => (typeof c === 'string' && HEX_COLOR_RE.test(c.trim()) ? c.trim() : null));
  if (clean.some((c) => c === null)) return undefined;
  return clean as PaletteColors;
}

apiApp.get('/health', (c) => {
  return c.json({ ok: true, timestamp: new Date().toISOString() });
});

apiApp.get('/proxy/image', (c) => {
  if (!checkRateLimit(c, 'proxy-image', 240, 60_000)) {
    return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
  }
  return handleImageProxy(c);
});
apiApp.get('/proxy/audio', (c) => {
  if (!checkRateLimit(c, 'proxy-audio', 120, 60_000)) {
    return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
  }
  return handleAudioProxy(c);
});

function detectPlatform(url: string): 'netease' | 'qq' | 'apple' | null {
  const lower = url.toLowerCase();
  if (lower.includes('163.com') || lower.includes('163cn.tv')) return 'netease';
  if (lower.includes('y.qq.com') || lower.includes('qq.com')) return 'qq';
  if (lower.includes('music.apple.com') || lower.includes('itunes.apple.com')) return 'apple';
  return null;
}

apiApp.post('/playlist/import', async (c) => {
  if (!checkRateLimit(c, 'playlist-import', 30, 5 * 60_000)) {
    return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
  }
  const parsed = await readJsonBodyWithLimit<{ input?: string; url?: string }>(c, 16 * 1024);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }
  try {
    const body = parsed.data;
    const raw = (body.input || body.url || '').trim();
    const extracted = extractFirstUrl(raw);
    if (!extracted) {
      return c.json(
        { error: '未能识别到有效链接，请粘贴网易云音乐、QQ 音乐或 Apple Music 的公开歌单分享链接' },
        400,
      );
    }

    if (!isSafePlaylistUrl(extracted)) {
      return c.json(
        { error: '暂仅支持网易云音乐、QQ 音乐、Apple Music 公开歌单链接导入，你也可以切换到「单曲搜索」添加' },
        400,
      );
    }

    const finalUrl = await resolveFinalUrl(extracted);
    const platform = detectPlatform(finalUrl) || detectPlatform(extracted);

    if (!platform) {
      return c.json(
        { error: '暂仅支持网易云音乐、QQ 音乐、Apple Music 公开歌单链接导入，你也可以切换到「单曲搜索」添加' },
        400,
      );
    }

    const result =
      platform === 'netease'
        ? await importNeteasePlaylist(finalUrl)
        : platform === 'qq'
          ? await importQQPlaylist(finalUrl)
          : await importApplePlaylist(finalUrl);

    return c.json(result);
  } catch (err) {
    console.error('[playlist/import]', err);
    return c.json(
      { error: err instanceof Error ? err.message : '歌单解析失败，请检查链接是否公开有效' },
      400,
    );
  }
});

apiApp.get('/search', async (c) => {
  if (!checkRateLimit(c, 'search', 90, 60_000)) {
    return c.json({ tracks: [], error: '搜索过于频繁，请稍候再试' }, 429);
  }
  const q = (c.req.query('q') || '').trim().slice(0, 120);
  if (!q) {
    return c.json({ tracks: [] });
  }

  const cacheKey = normalizeText(q) || q.toLowerCase();
  const now = Date.now();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    c.header('Cache-Control', 'public, max-age=120');
    return c.json({ tracks: cached.tracks });
  }

  try {
    let promise = inflightSearches.get(cacheKey);
    if (!promise) {
      promise = (async () => {
        const [itunesTW, itunesUS, netease] = await Promise.all([
          searchItunes(q, 'TW', 12),
          searchItunes(q, 'US', 8),
          searchNetease(q, 10),
        ]);

        const seen = new Set<string>();
        const tracks: SearchTrackResult[] = [];

        // Prioritize entries with previewUrl (TW + US) so immediate audition works cleanly
        const ordered = [...itunesTW, ...itunesUS, ...netease];
        for (const item of ordered) {
          const key = `${normalizeText(item.title)}::${normalizeText(item.artist.split('/')[0] || item.artist)}`;
          if (!key || key === '::' || seen.has(key)) continue;
          seen.add(key);
          tracks.push(item);
          if (tracks.length >= 24) break;
        }
        return tracks;
      })().finally(() => {
        inflightSearches.delete(cacheKey);
      });
      inflightSearches.set(cacheKey, promise);
    }

    const tracks = await promise;
    if (tracks.length > 0) {
      const writeNow = Date.now();
      if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
        for (const [k, v] of searchCache.entries()) {
          if (v.expiresAt <= writeNow) searchCache.delete(k);
        }
        if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
          const oldestKey = searchCache.keys().next().value;
          if (oldestKey !== undefined) searchCache.delete(oldestKey);
        }
      }
      searchCache.set(cacheKey, { tracks, expiresAt: writeNow + SEARCH_CACHE_TTL_MS });
    }
    c.header('Cache-Control', 'public, max-age=120');
    return c.json({ tracks });
  } catch (err) {
    console.error('[search]', err);
    return c.json({ tracks: [], error: '搜索服务暂时繁忙' }, 500);
  }
});

apiApp.post('/audio/resolve', async (c) => {
  if (!checkRateLimit(c, 'audio-resolve', 60, 5 * 60_000)) {
    return c.json({ results: [], error: '试听匹配过于频繁，请稍后再试' }, 429);
  }
  const parsed = await readJsonBodyWithLimit<{ tracks?: Array<Partial<TrackItem>> }>(c, 64 * 1024);
  if (!parsed.ok) {
    return c.json({ results: [], error: parsed.error }, parsed.status);
  }
  try {
    const body = parsed.data;
    const items = Array.isArray(body.tracks) ? body.tracks.slice(0, 12) : [];
    const results = await resolveTrackPreviews(items, {
      concurrency: 4,
      perTrackTimeoutMs: 4500,
      totalTimeoutMs: 6000,
    });
    return c.json({ results });
  } catch (err) {
    console.error('[audio/resolve]', err);
    return c.json({ results: [] }, 500);
  }
});

apiApp.post('/reports', async (c) => {
  if (!checkRateLimit(c, 'reports-post', 20, 10 * 60_000)) {
    return c.json({ error: '生成过于频繁，请稍后再试' }, 429);
  }
  const parsed = await readJsonBodyWithLimit<Partial<Top10Report>>(c, 2 * 1024 * 1024);
  if (!parsed.ok) {
    return c.json(
      { error: parsed.status === 413 ? '请求内容过大，请压缩自定义封面后重试' : parsed.error },
      parsed.status,
    );
  }
  try {
    const body = parsed.data;
    if (!Array.isArray(body.tracks) || body.tracks.length !== 10) {
      return c.json({ error: '请选满 10 首歌曲后再生成年度放映厅' }, 400);
    }

    const id = nanoid(8);
    const tracks: TrackItem[] = body.tracks.map((tr, i) => ({
      id: String(tr.id || `track-${i + 1}`).slice(0, 80),
      rank: i + 1,
      title: String(tr.title || '未知曲目').trim().slice(0, 120) || '未知曲目',
      artist: String(tr.artist || '未知歌手').trim().slice(0, 120) || '未知歌手',
      album: tr.album ? String(tr.album).trim().slice(0, 120) : undefined,
      coverUrl: sanitizeCoverUrl(tr.coverUrl),
      previewUrl: sanitizePreviewUrl(tr.previewUrl),
      sourcePlatform: tr.sourcePlatform || 'custom',
      palette: sanitizePalette(tr.palette),
      paletteVersion:
        typeof tr.paletteVersion === 'number' &&
        Number.isFinite(tr.paletteVersion) &&
        tr.paletteVersion > 0
          ? Math.round(tr.paletteVersion)
          : undefined,
    }));

    const parsedYear = Math.round(Number(body.year) || 2026);
    const year = Math.max(1950, Math.min(2099, parsedYear));

    const report: Top10Report = {
      id,
      year,
      curatorName: String(body.curatorName || '匿名乐迷').trim().slice(0, 40) || '匿名乐迷',
      stageMode: 'story-cinema',
      tracks,
      createdAt: new Date().toISOString(),
    };

    await saveReport(report);
    return c.json({ id, report }, 201);
  } catch (err) {
    console.error('[reports POST]', err);
    return c.json({ error: '保存报告失败，请稍后重试' }, 500);
  }
});

// Deduplicate concurrent `?hydrate=1` requests for the same report ID so viral
// link opens don't trigger redundant upstream Apple calls or duplicate DB writes.
const inflightHydrations = new Map<string, Promise<Top10Report>>();

apiApp.get('/reports/:id', async (c) => {
  const hydrate = c.req.query('hydrate') === '1';
  // Hydrated reports must never be shared-cached: they may be filled from external preview
  // providers and depend on per-IP rate limiting. Normal report reads stay cacheable.
  if (hydrate) c.header('Cache-Control', 'no-store');

  const id = c.req.param('id');
  if (!id || id.length > 64) {
    return c.json({ error: '无效的报告 ID' }, 400);
  }
  const report = await getReport(id);
  if (!report) {
    return c.json({ error: '未找到该年度放映厅' }, 404);
  }

  if (!hydrate) {
    c.header('Cache-Control', 'public, max-age=300');
    return c.json({ report });
  }

  const missing = report.tracks
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => !track.previewUrl);
  if (missing.length === 0) {
    return c.json({ report });
  }

  const existingHydration = inflightHydrations.get(id);
  if (existingHydration) {
    try {
      const hydrated = await existingHydration;
      return c.json({ report: hydrated });
    } catch {
      return c.json({ report });
    }
  }

  if (!checkRateLimit(c, 'reports-hydrate', 30, 5 * 60_000)) {
    return c.json({ error: '试听补齐过于频繁，请稍后再试' }, 429);
  }

  const hydratePromise = (async (): Promise<Top10Report> => {
    const resolved = await resolveTrackPreviews(
      missing.map(({ track }) => track),
      {
        concurrency: 4,
        perTrackTimeoutMs: 4500,
        totalTimeoutMs: 5500,
      },
    );

    let changed = false;
    resolved.forEach((result, i) => {
      const position = missing[i];
      if (!position) return;
      const current = report.tracks[position.index];
      if (!current) return;
      const previewUrl = current.previewUrl || result.previewUrl;
      const coverUrl = current.coverUrl || result.coverUrl || '';
      if (previewUrl === current.previewUrl && coverUrl === current.coverUrl) return;
      report.tracks[position.index] = { ...current, previewUrl, coverUrl };
      changed = true;
    });

    if (changed) await saveReport(report);
    return report;
  })().finally(() => {
    inflightHydrations.delete(id);
  });

  inflightHydrations.set(id, hydratePromise);

  try {
    const hydrated = await hydratePromise;
    return c.json({ report: hydrated });
  } catch (err) {
    console.error('[reports GET hydrate]', err);
    // A missing preview should never make an otherwise valid short link unreadable.
    return c.json({ report });
  }
});
