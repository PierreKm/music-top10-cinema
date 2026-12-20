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

export function decodeReportPayload(encoded: string): Top10Report | null {
  try {
    const raw = LZString.decompressFromEncodedURIComponent(encoded);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CompactReport;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.t) || parsed.t.length === 0) {
      return null;
    }
    const tracks: TrackItem[] = parsed.t
      .map((item, idx) => ({
        id: item.i || `t-${idx}`,
        rank: typeof item.r === 'number' ? item.r : idx + 1,
        title: String(item.ti || ''),
        artist: String(item.ar || ''),
        album: item.al ? String(item.al) : undefined,
        coverUrl: String(item.cv || ''),
        previewUrl: item.pv ? String(item.pv) : undefined,
        sourcePlatform: item.sp || 'custom',
        palette: item.pl,
        paletteVersion: typeof item.plv === 'number' ? item.plv : undefined,
      }))
      .sort((a, b) => a.rank - b.rank);

    return {
      id: String(parsed.id || 'shared'),
      year: Number(parsed.y) || 2026,
      curatorName: String(parsed.n || '匿名乐迷'),
      stageMode: 'story-cinema',
      tracks,
      createdAt: String(parsed.c || new Date().toISOString()),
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
