import LZString from 'lz-string';
import type { MusicPlatform, PaletteColors, Top10Report, TrackItem } from '../types/music';

interface CompactReport {
  v: 1;
  id: string;
  y: number;
  n: string;
  c: string;
  t: Array<{
    i: string;
    r: number;
    ti: string;
    ar: string;
    al?: string;
    cv: string;
    pv?: string;
    sp: MusicPlatform;
    pl?: PaletteColors;
    plv?: number;
  }>;
}

function sanitizeUrlForShare(url?: string): string {
  if (!url) return '';
  // Omit huge inline base64 payloads from URL hash to keep share links compact
  if (url.startsWith('data:') && url.length > 20_000) return '';
  if (url.startsWith('blob:')) return '';
  return url;
}

export function encodeReportPayload(report: Top10Report): string {
  const compact: CompactReport = {
    v: 1,
    id: report.id,
    y: report.year,
    n: report.curatorName,
    c: report.createdAt,
    t: report.tracks.map((tr) => ({
      i: tr.id,
      r: tr.rank,
      ti: tr.title,
      ar: tr.artist,
      al: tr.album,
      cv: sanitizeUrlForShare(tr.coverUrl),
      pv: sanitizeUrlForShare(tr.previewUrl) || undefined,
      sp: tr.sourcePlatform,
      pl: tr.palette,
      plv: tr.paletteVersion,
    })),
  };
  return LZString.compressToEncodedURIComponent(JSON.stringify(compact));
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_ENCODED_PAYLOAD_LEN = 16_000;

function sanitizeDecodedCoverUrl(raw: unknown): string {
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

function sanitizeDecodedPreviewUrl(raw: unknown): string | undefined {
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

function sanitizeDecodedPalette(raw: unknown): PaletteColors | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const clean = raw.map((c) => (typeof c === 'string' && HEX_COLOR_RE.test(c.trim()) ? c.trim() : null));
  if (clean.some((c) => c === null)) return undefined;
  return clean as PaletteColors;
}

export function decodeReportPayload(encoded: string): Top10Report | null {
  try {
    if (!encoded || encoded.length > MAX_ENCODED_PAYLOAD_LEN) return null;
    const raw = LZString.decompressFromEncodedURIComponent(encoded);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CompactReport;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.t) || parsed.t.length === 0) {
      return null;
    }
    const tracks: TrackItem[] = parsed.t
      .slice(0, 10)
      .map((item, idx) => ({
        id: String(item.i || `t-${idx}`).slice(0, 80),
        rank: typeof item.r === 'number' && Number.isFinite(item.r) ? Math.max(1, Math.min(10, Math.round(item.r))) : idx + 1,
        title: String(item.ti || '').trim().slice(0, 120),
        artist: String(item.ar || '').trim().slice(0, 120),
        album: item.al ? String(item.al).trim().slice(0, 120) : undefined,
        coverUrl: sanitizeDecodedCoverUrl(item.cv),
        previewUrl: sanitizeDecodedPreviewUrl(item.pv),
        sourcePlatform: item.sp || 'custom',
        palette: sanitizeDecodedPalette(item.pl),
        paletteVersion:
          typeof item.plv === 'number' && Number.isFinite(item.plv) && item.plv > 0
            ? Math.round(item.plv)
            : undefined,
      }))
      .sort((a, b) => a.rank - b.rank);

    const parsedYear = Math.round(Number(parsed.y) || 2026);
    const year = Math.max(1950, Math.min(2099, parsedYear));

    return {
      id: String(parsed.id || 'shared').slice(0, 64),
      year,
      curatorName: String(parsed.n || '匿名乐迷').trim().slice(0, 40) || '匿名乐迷',
      stageMode: 'story-cinema',
      tracks,
      createdAt: String(parsed.c || new Date().toISOString()).slice(0, 40),
    };
  } catch {
    return null;
  }
}

export function extractHashPayload(hashString: string): Top10Report | null {
  if (!hashString) return null;
  const cleaned = hashString.startsWith('#') ? hashString.slice(1) : hashString;
  const params = new URLSearchParams(cleaned);
  const encoded = params.get('d');
  if (!encoded) return null;
  return decodeReportPayload(encoded);
}

export function buildShareUrl(report: Top10Report, includeHashFallback = true): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const base = `${origin}/s/${encodeURIComponent(report.id)}`;
  if (!includeHashFallback) return base;
  const encoded = encodeReportPayload(report);
  // Keep URL well within practical QR / browser limits while providing stateless fallback
  if (encoded && encoded.length < 3200) {
    return `${base}#d=${encoded}`;
  }
  return base;
}
