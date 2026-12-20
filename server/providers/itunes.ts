import type { SearchTrackResult } from '../../src/types/music.js';
import { BROWSER_UA, normalizeText } from './urlUtils.js';

interface ItunesTrackRaw {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
}

interface ItunesSearchResponse {
  resultCount?: number;
  results?: ItunesTrackRaw[];
}

export function upgradeItunesArtwork(url?: string): string {
  if (!url) return '';
  return url.replace(/\d+x\d+bb\.(jpg|png|webp)/i, '600x600bb.jpg');
}

export async function searchItunes(
  query: string,
  country: 'CN' | 'US' | 'HK' | 'TW' | 'JP' = 'TW',
  limit = 15,
): Promise<SearchTrackResult[]> {
  if (!query.trim()) return [];
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=${country}&limit=${limit}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as ItunesSearchResponse;
    if (!Array.isArray(data.results)) return [];
    return data.results
      .filter((r) => r.trackName && r.artistName)
      .map((r) => ({
        id: `itunes-${country}-${r.trackId ?? Math.random().toString(36).slice(2, 9)}`,
        title: r.trackName!.trim(),
        artist: r.artistName!.trim(),
        album: r.collectionName?.trim(),
        coverUrl: upgradeItunesArtwork(r.artworkUrl100 || r.artworkUrl60),
        previewUrl: r.previewUrl || undefined,
        sourcePlatform: 'itunes' as const,
        durationMs: r.trackTimeMillis,
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function tokenScore(target: string, candidate: string): number {
  const a = normalizeText(target);
  const b = normalizeText(candidate);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.8;
  const tokensA = a.split(' ').filter(Boolean);
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.length === 0) return 0;
  let hits = 0;
  for (const tok of tokensA) {
    if (tokensB.has(tok)) hits += 1;
    else if (b.includes(tok)) hits += 0.6;
  }
  return hits / tokensA.length;
}

export async function findBestAudioPreview(
  title: string,
  artist: string,
): Promise<{ previewUrl?: string; coverUrl?: string }> {
  const cleanArtist = artist.split('/')[0]?.trim() || artist;
  const query = `${title} ${cleanArtist}`.trim();
  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff]/.test(query);

  const [twResults, hkResults, usResults] = await Promise.all([
    searchItunes(query, 'TW', 8),
    hasCjk ? searchItunes(query, 'HK', 6) : Promise.resolve([]),
    searchItunes(query, 'US', 8),
  ]);

  // Keep Apple's natural relevance order within each region while prioritizing previewable results
  const merged = [...twResults, ...hkResults, ...usResults].filter((item) => item.previewUrl);

  if (merged.length === 0) {
    // Retry with title only in TW and US if artist formatting differed heavily
    const [fbTw, fbUs] = await Promise.all([
      searchItunes(title, 'TW', 6),
      searchItunes(title, 'US', 6),
    ]);
    const fallback = [...fbTw, ...fbUs].filter((item) => item.previewUrl);
    if (fallback.length === 0) return {};
    const first = fallback[0];
    return { previewUrl: first.previewUrl, coverUrl: first.coverUrl };
  }

  let best: SearchTrackResult | null = null;
  let bestScore = -1;
  for (let i = 0; i < merged.length; i++) {
    const item = merged[i];
    const tScore = tokenScore(title, item.title);
    const aScore = tokenScore(cleanArtist, item.artist);
    // Avoid selecting Live/Karaoke/Instrumental when original exists
    const isLiveOrAlt = /\b(live|karaoke|instrumental|remix|cover|acoustic)\b|纯音乐|伴奏|翻唱/i.test(item.title)
      && !/\b(live|karaoke|instrumental|remix|cover|acoustic)\b/i.test(title);
    const altPenalty = isLiveOrAlt ? -0.35 : 0;
    const rankBonus = Math.max(0, 0.12 - i * 0.015);
    const score = tScore * 0.6 + aScore * 0.4 + rankBonus + altPenalty;
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  // For CJK Simplified-vs-Traditional queries, trust top Apple match even when char codes differ
  if (!best || (!hasCjk && bestScore < 0.3)) {
    const topClean = merged.find(
      (m) => !/\b(karaoke|instrumental|伴奏)\b/i.test(m.title),
    ) || merged[0];
    return hasCjk ? { previewUrl: topClean.previewUrl, coverUrl: topClean.coverUrl } : {};
  }
  return {
    previewUrl: best.previewUrl,
    coverUrl: best.coverUrl,
  };
}
