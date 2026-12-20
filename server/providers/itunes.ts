import type { SearchTrackResult } from '../../src/types/music.js';
import { BROWSER_UA, normalizeText } from './urlUtils.js';

export type ItunesCountry = 'CN' | 'US' | 'HK' | 'TW' | 'JP' | 'KR' | 'SG';

export type PreviewMatchStatus = 'matched' | 'not_found' | 'error';

export interface AudioPreviewMatch {
  previewUrl?: string;
  coverUrl?: string;
  status: PreviewMatchStatus;
}

export interface FindBestAudioPreviewOptions {
  album?: string;
  totalTimeoutMs?: number;
  stepTimeoutMs?: number;
}

interface ItunesTrackRaw {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionId?: number;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
}

interface ItunesAlbumRaw {
  wrapperType?: string;
  collectionType?: string;
  collectionId?: number;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackCount?: number;
}

interface ItunesSearchResponse<T> {
  resultCount?: number;
  results?: T[];
}

interface ItunesCandidate extends SearchTrackResult {
  collectionId?: number;
  order: number;
  searchCountry: ItunesCountry;
}

interface SongSearchOutcome {
  candidates: ItunesCandidate[];
  failed: boolean;
}

interface AlbumSearchOutcome {
  albums: ItunesAlbumRaw[];
  failed: boolean;
}

interface AlbumLookupOutcome {
  candidates: ItunesCandidate[];
  failed: boolean;
}

interface VersionMarkers {
  hardTokens: Set<string>;
  softTokens: Set<string>;
}

interface CandidateScore {
  candidate: ItunesCandidate;
  score: number;
  titleScore: number;
  artistScore: number;
  albumScore: number;
}

interface PreviewTarget {
  title: string;
  artist: string;
  album?: string;
  hasHan: boolean;
  hasKana: boolean;
  hasHangul: boolean;
  trusted: boolean;
  markers: VersionMarkers;
  featureCredits: string[];
}

interface CollectionCandidate {
  collectionId: number;
  country: ItunesCountry;
  albumName: string;
  artistName: string;
  artworkUrl: string;
  order: number;
  score: number;
}

interface PreviewCacheEntry {
  value: AudioPreviewMatch;
  expiresAt: number;
}

const DEFAULT_RESOLVE_TOTAL_TIMEOUT_MS = 4500;
const DEFAULT_RESOLVE_STEP_TIMEOUT_MS = 1800;
const MIN_REMOTE_CALL_MS = 250;
const MAX_REMOTE_CALLS = 5;
const MAX_ALBUM_LOOKUPS = 2;
const MAX_REGION_FALLBACKS = 2;
const SEARCH_LIMIT_PRIMARY = 25;
const SEARCH_LIMIT_FALLBACK = 12;
const ALBUM_SEARCH_LIMIT = 5;
const LOOKUP_LIMIT = 200;

const PREVIEW_CACHE_MAX_ENTRIES = 500;
const PREVIEW_CACHE_POSITIVE_TTL_MS = 24 * 60 * 60_000;
// User-facing negative cache: avoid re-querying Apple for genuinely absent songs for 30 minutes.
const PREVIEW_CACHE_NEGATIVE_TTL_MS = 30 * 60_000;

const MIN_TITLE_SCORE = 0.72;
// 0.8 (not 0.5): sharing a single first name such as "Steve" must not count as the same
// artist, otherwise "Steve Lacy" would accept "Steve Gadd Band" for a same-titled song.
const MIN_ARTIST_SCORE = 0.8;
const TRUSTED_SIGNAL_SCORE = 0.6;
const MIN_ALBUM_SCORE = 0.55;

const HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const KANA_RE = /[\u3040-\u30ff\u31f0-\u31ff]/;
const HANGUL_RE = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/;

// Version markers only count when they appear in brackets or after a dash-separated suffix.
// This avoids penalising titles such as "Live Forever" whose base title merely contains "live".
const HARD_VERSION_RE =
  /\b(?:live|remix|remixed|instrumental|karaoke|cover|acoustic|demo)\b|伴奏|纯音乐|现场|翻唱|混音/gi;
const SOFT_VERSION_RE =
  /\b(?:remaster(?:ed)?|edit|extended|bonus|radio|short|mono|stereo|deluxe|explicit|clean|version|mix)\b|重制|版/gi;

const COUNTRY_FALLBACKS: Record<ItunesCountry, ItunesCountry[]> = {
  US: ['TW', 'HK', 'SG', 'JP', 'KR'],
  TW: ['HK', 'US', 'SG', 'JP', 'KR'],
  HK: ['TW', 'US', 'SG', 'JP', 'KR'],
  JP: ['TW', 'US', 'HK', 'KR', 'SG'],
  KR: ['US', 'TW', 'JP', 'HK', 'SG'],
  SG: ['US', 'TW', 'HK', 'JP', 'KR'],
  CN: ['TW', 'HK', 'US', 'JP', 'KR'],
};

const previewCache = new Map<string, PreviewCacheEntry>();
const previewInflight = new Map<string, Promise<AudioPreviewMatch>>();

export function upgradeItunesArtwork(url?: string): string {
  if (!url) return '';
  return url.replace(/\d+x\d+bb\.(jpg|png|webp)/i, '600x600bb.jpg');
}

async function fetchItunesJson<T>(url: string, timeoutMs: number): Promise<T | null> {
  const boundedTimeout = Math.max(120, Math.trunc(timeoutMs));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), boundedTimeout);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapItunesCandidate(
  raw: ItunesTrackRaw,
  country: ItunesCountry,
  order: number,
  fallbackArtwork = '',
): ItunesCandidate | null {
  const title = raw.trackName?.trim();
  const artist = raw.artistName?.trim();
  if (!title || !artist) return null;
  const rawId = raw.trackId ?? `${order}-${Math.random().toString(36).slice(2, 9)}`;
  return {
    id: `itunes-${country}-${rawId}`,
    title,
    artist,
    album: raw.collectionName?.trim(),
    coverUrl: upgradeItunesArtwork(raw.artworkUrl100 || raw.artworkUrl60 || fallbackArtwork),
    previewUrl: raw.previewUrl?.trim() || undefined,
    sourcePlatform: 'itunes',
    durationMs: typeof raw.trackTimeMillis === 'number' ? raw.trackTimeMillis : undefined,
    collectionId: typeof raw.collectionId === 'number' ? raw.collectionId : undefined,
    order,
    searchCountry: country,
  };
}

async function searchItunesSongsRaw(
  query: string,
  country: ItunesCountry,
  limit: number,
  timeoutMs: number,
): Promise<SongSearchOutcome> {
  if (!query.trim()) return { candidates: [], failed: false };
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=${country}&limit=${safeLimit}`;
  const data = await fetchItunesJson<ItunesSearchResponse<ItunesTrackRaw>>(url, timeoutMs);
  if (!data) return { candidates: [], failed: true };
  const rawResults = Array.isArray(data.results) ? data.results : [];
  const candidates: ItunesCandidate[] = [];
  for (const [index, raw] of rawResults.entries()) {
    const candidate = mapItunesCandidate(raw, country, index);
    if (candidate) candidates.push(candidate);
  }
  return { candidates, failed: false };
}

async function searchItunesAlbumsRaw(
  query: string,
  country: ItunesCountry,
  limit: number,
  timeoutMs: number,
): Promise<AlbumSearchOutcome> {
  if (!query.trim()) return { albums: [], failed: false };
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=album&country=${country}&limit=${safeLimit}`;
  const data = await fetchItunesJson<ItunesSearchResponse<ItunesAlbumRaw>>(url, timeoutMs);
  if (!data) return { albums: [], failed: true };
  const albums = Array.isArray(data.results)
    ? data.results.filter((album) => Boolean(album.collectionId && album.collectionName && album.artistName))
    : [];
  return { albums, failed: false };
}

async function lookupItunesAlbumRaw(
  collectionId: number,
  country: ItunesCountry,
  timeoutMs: number,
): Promise<AlbumLookupOutcome> {
  const url = `https://itunes.apple.com/lookup?id=${collectionId}&entity=song&country=${country}&limit=${LOOKUP_LIMIT}`;
  const data = await fetchItunesJson<ItunesSearchResponse<ItunesTrackRaw>>(url, timeoutMs);
  if (!data) return { candidates: [], failed: true };
  const results = Array.isArray(data.results) ? data.results : [];
  const albumResult = results.find((raw) => !raw.trackName && raw.artworkUrl100) || results.find((raw) => !raw.trackName);
  const fallbackArtwork = albumResult?.artworkUrl100 || albumResult?.artworkUrl60 || '';
  const candidates: ItunesCandidate[] = [];
  let order = 0;
  for (const raw of results) {
    if (!raw.trackName) continue;
    const candidate = mapItunesCandidate(raw, country, order, fallbackArtwork);
    if (candidate) {
      candidates.push(candidate);
      order += 1;
    }
  }
  return { candidates, failed: false };
}

export async function searchItunes(
  query: string,
  country: ItunesCountry = 'TW',
  limit = 15,
): Promise<SearchTrackResult[]> {
  if (!query.trim()) return [];
  const outcome = await searchItunesSongsRaw(query, country, limit, 8000);
  return outcome.candidates.map(
    ({ collectionId: _collectionId, order: _order, searchCountry: _searchCountry, ...track }) => track,
  );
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

function splitArtistCredits(raw: string): string[] {
  return raw
    .split(/\s*(?:\/|、|,|;|\bfeat\.?\b|\bft\.?\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function artistScore(targetArtist: string, candidateArtist: string): number {
  if (!targetArtist.trim()) return 1;
  if (!candidateArtist.trim()) return 0;
  const targetParts = Array.from(new Set([targetArtist, ...splitArtistCredits(targetArtist)]));
  const candidateParts = Array.from(new Set([candidateArtist, ...splitArtistCredits(candidateArtist)]));
  let best = 0;
  for (const target of targetParts) {
    for (const candidate of candidateParts) {
      best = Math.max(best, tokenScore(target, candidate));
    }
  }
  return best;
}

function extractBracketContents(raw: string): string[] {
  const contents: string[] = [];
  const bracketRe = /[\(（\[【]([^\)）\]】]*)[\)）\]】]/g;
  let match: RegExpExecArray | null;
  while ((match = bracketRe.exec(raw)) !== null) {
    if (match[1]) contents.push(match[1]);
  }
  const suffix = raw.match(/\s[-–—]\s(.+)$/);
  if (suffix?.[1]) contents.push(suffix[1]);
  return contents;
}

function extractFeatureCredits(title: string): string[] {
  const credits: string[] = [];
  for (const content of extractBracketContents(title)) {
    const match = content.match(/\b(?:feat\.?|ft\.?)\s+(.+)$/i);
    if (match?.[1]) credits.push(match[1].trim());
  }
  return credits;
}

function extractVersionMarkers(raw: string): VersionMarkers {
  const content = extractBracketContents(raw).join(' ');
  const hardTokens = new Set((content.match(HARD_VERSION_RE) ?? []).map((token) => token.toLowerCase()));
  const softTokens = new Set((content.match(SOFT_VERSION_RE) ?? []).map((token) => token.toLowerCase()));
  for (const token of hardTokens) softTokens.delete(token);
  return { hardTokens, softTokens };
}

function mergeVersionMarkers(...markers: Array<VersionMarkers | undefined>): VersionMarkers {
  const hardTokens = new Set<string>();
  const softTokens = new Set<string>();
  for (const marker of markers) {
    if (!marker) continue;
    for (const token of marker.hardTokens) hardTokens.add(token);
    for (const token of marker.softTokens) softTokens.add(token);
  }
  for (const token of hardTokens) softTokens.delete(token);
  return { hardTokens, softTokens };
}

function versionPenalty(target: VersionMarkers, candidate: VersionMarkers): number {
  let penalty = 0;
  for (const token of candidate.hardTokens) {
    if (!target.hardTokens.has(token)) penalty -= 0.2;
  }
  for (const token of candidate.softTokens) {
    if (!target.softTokens.has(token) && !target.hardTokens.has(token)) penalty -= 0.07;
  }
  for (const token of target.hardTokens) {
    if (!candidate.hardTokens.has(token)) penalty -= 0.08;
  }
  for (const token of target.softTokens) {
    if (!candidate.softTokens.has(token) && !candidate.hardTokens.has(token)) penalty -= 0.02;
  }
  return Math.max(-0.35, penalty);
}

function featurePenalty(target: PreviewTarget, candidateTitle: string): number {
  if (target.featureCredits.length > 0) return 0;
  const credits = extractFeatureCredits(candidateTitle);
  if (credits.length === 0) return 0;
  const everyCreditIsAlreadyCredited = credits.every(
    (credit) => artistScore(target.artist, credit) >= MIN_ARTIST_SCORE,
  );
  return everyCreditIsAlreadyCredited ? 0 : -0.12;
}

function buildPreviewTarget(title: string, artist: string, album?: string): PreviewTarget {
  const combined = `${title} ${artist} ${album ?? ''}`;
  const hasHan = HAN_RE.test(combined);
  const hasKana = KANA_RE.test(combined);
  const hasHangul = HANGUL_RE.test(combined);
  return {
    title,
    artist,
    album,
    hasHan,
    hasKana,
    hasHangul,
    trusted: hasHan || hasKana || hasHangul,
    markers: mergeVersionMarkers(extractVersionMarkers(title), extractVersionMarkers(album ?? '')),
    featureCredits: extractFeatureCredits(title),
  };
}

function primaryCountryFor(target: PreviewTarget): ItunesCountry {
  if (target.hasKana) return 'JP';
  if (target.hasHan) return 'TW';
  if (target.hasHangul) return 'KR';
  return 'US';
}

function scoreCandidate(target: PreviewTarget, candidate: ItunesCandidate): CandidateScore {
  const titleScore = tokenScore(target.title, candidate.title);
  const artist = artistScore(target.artist, candidate.artist);
  const album = target.album ? tokenScore(target.album, candidate.album || '') : 0;
  const candidateMarkers = mergeVersionMarkers(
    extractVersionMarkers(candidate.title),
    extractVersionMarkers(candidate.album || ''),
  );
  const base = target.album
    ? titleScore * 0.5 + artist * 0.33 + album * 0.17
    : titleScore * 0.6 + artist * 0.4;
  const rankBonus = Math.max(0, 0.05 - candidate.order * 0.0025);
  const score =
    base +
    versionPenalty(target.markers, candidateMarkers) +
    featurePenalty(target, candidate.title) +
    rankBonus;
  return {
    candidate,
    score,
    titleScore,
    artistScore: artist,
    albumScore: album,
  };
}

function isCleanCandidate(candidate: ItunesCandidate): boolean {
  const markers = mergeVersionMarkers(
    extractVersionMarkers(candidate.title),
    extractVersionMarkers(candidate.album || ''),
  );
  return markers.hardTokens.size === 0;
}

function pickCandidate(
  target: PreviewTarget,
  candidates: ItunesCandidate[],
  trusted: boolean,
): ItunesCandidate | null {
  const previewable = candidates.filter((candidate) => Boolean(candidate.previewUrl));
  if (previewable.length === 0) return null;

  const scored = previewable.map((candidate) => scoreCandidate(target, candidate));
  const strict = scored
    .filter((item) => item.titleScore >= MIN_TITLE_SCORE && item.artistScore >= MIN_ARTIST_SCORE)
    .sort((a, b) => b.score - a.score)[0];
  if (strict) return strict.candidate;
  if (!trusted) return null;

  const signalBest = scored
    .filter(
      (item) =>
        item.titleScore >= TRUSTED_SIGNAL_SCORE ||
        item.artistScore >= TRUSTED_SIGNAL_SCORE ||
        item.albumScore >= 0.7,
    )
    .sort((a, b) => b.score - a.score)[0];
  if (signalBest) return signalBest.candidate;

  // CJK scripts (simplified/traditional and localized artist names) may not token-match
  // Apple's metadata at all. Keep the legacy Apple TW relevance fallback in that case;
  // it is intentionally limited to CJK-like metadata, since Latin queries require an
  // explicit artist match and therefore reject same-name covers by other artists.
  return previewable.find(isCleanCandidate) ?? previewable[0];
}

function collectCollectionCandidates(
  candidates: ItunesCandidate[],
  target: PreviewTarget,
): CollectionCandidate[] {
  if (!target.album) return [];
  const found = new Map<string, CollectionCandidate>();
  for (const candidate of candidates) {
    if (!candidate.collectionId || !candidate.album) continue;
    const artist = artistScore(target.artist, candidate.artist);
    const album = tokenScore(target.album, candidate.album);
    if (artist < MIN_ARTIST_SCORE || album < MIN_ALBUM_SCORE) continue;
    const key = `${candidate.searchCountry}:${candidate.collectionId}`;
    const markerPenalty = versionPenalty(target.markers, extractVersionMarkers(candidate.album));
    const score = artist * 0.4 + album * 0.6 + markerPenalty;
    const existing = found.get(key);
    if (existing && existing.score >= score) continue;
    found.set(key, {
      collectionId: candidate.collectionId,
      country: candidate.searchCountry,
      albumName: candidate.album,
      artistName: candidate.artist,
      artworkUrl: candidate.coverUrl,
      order: candidate.order,
      score,
    });
  }
  return Array.from(found.values()).sort((a, b) => b.score - a.score || a.order - b.order);
}

function selectAlbumCandidates(albums: ItunesAlbumRaw[], target: PreviewTarget): ItunesAlbumRaw[] {
  if (!target.album) return [];
  const scored: Array<{ album: ItunesAlbumRaw; score: number; order: number }> = [];
  albums.forEach((album, index) => {
    const artist = artistScore(target.artist, album.artistName ?? '');
    const albumName = tokenScore(target.album!, album.collectionName ?? '');
    if (artist < MIN_ARTIST_SCORE || albumName < MIN_ALBUM_SCORE) return;
    const markerPenalty = versionPenalty(target.markers, extractVersionMarkers(album.collectionName ?? ''));
    scored.push({
      album,
      score: artist * 0.4 + albumName * 0.6 + markerPenalty,
      order: index,
    });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.album);
}

function matchedResult(candidate: ItunesCandidate): AudioPreviewMatch {
  return {
    previewUrl: candidate.previewUrl,
    coverUrl: candidate.coverUrl || undefined,
    status: 'matched',
  };
}

async function findBestAudioPreviewUncached(
  title: string,
  artist: string,
  album: string | undefined,
  options: FindBestAudioPreviewOptions,
): Promise<AudioPreviewMatch> {
  const target = buildPreviewTarget(title, artist, album);
  const primaryCountry = primaryCountryFor(target);
  const queryArtist = splitArtistCredits(artist)[0]?.trim() || artist;
  const query = `${title} ${queryArtist}`.trim();
  const totalTimeoutMs = Math.max(300, options.totalTimeoutMs ?? DEFAULT_RESOLVE_TOTAL_TIMEOUT_MS);
  const stepTimeoutMs = Math.max(200, options.stepTimeoutMs ?? DEFAULT_RESOLVE_STEP_TIMEOUT_MS);
  const deadline = Date.now() + totalTimeoutMs;

  let remoteCalls = 0;
  let albumLookups = 0;
  let failed = false;
  let incomplete = false;

  const remaining = () => deadline - Date.now();
  const canSpendCall = () => remoteCalls < MAX_REMOTE_CALLS && remaining() >= MIN_REMOTE_CALL_MS;
  const callTimeout = () => Math.max(150, Math.min(stepTimeoutMs, remaining()));

  const runSongSearch = async (
    country: ItunesCountry,
    limit: number,
  ): Promise<SongSearchOutcome | null> => {
    if (!canSpendCall()) {
      incomplete = true;
      return null;
    }
    remoteCalls += 1;
    const outcome = await searchItunesSongsRaw(query, country, limit, callTimeout());
    if (outcome.failed) failed = true;
    return outcome;
  };

  const runAlbumSearch = async (): Promise<AlbumSearchOutcome | null> => {
    if (!canSpendCall()) {
      incomplete = true;
      return null;
    }
    remoteCalls += 1;
    const outcome = await searchItunesAlbumsRaw(
      `${album ?? ''} ${queryArtist}`.trim(),
      primaryCountry,
      ALBUM_SEARCH_LIMIT,
      callTimeout(),
    );
    if (outcome.failed) failed = true;
    return outcome;
  };

  const runAlbumLookup = async (
    collectionId: number,
    country: ItunesCountry,
  ): Promise<AlbumLookupOutcome | null> => {
    if (albumLookups >= MAX_ALBUM_LOOKUPS) return null;
    if (!canSpendCall()) {
      incomplete = true;
      return null;
    }
    albumLookups += 1;
    remoteCalls += 1;
    const outcome = await lookupItunesAlbumRaw(collectionId, country, callTimeout());
    if (outcome.failed) failed = true;
    return outcome;
  };

  const primaryOutcome = await runSongSearch(primaryCountry, SEARCH_LIMIT_PRIMARY);
  if (primaryOutcome) {
    const match = pickCandidate(target, primaryOutcome.candidates, target.trusted);
    if (match) return matchedResult(match);
  }

  // Album fallback: first reuse collection IDs already present in the primary song results,
  // then explicitly search albums. This is what recovers newer album tracks that Apple's
  // song relevance search fails to surface (e.g. "oh yeah?" by Steve Lacy).
  if (album) {
    const initialCollections = primaryOutcome
      ? collectCollectionCandidates(primaryOutcome.candidates, target)
      : [];

    const tryCollection = async (collection: CollectionCandidate): Promise<AudioPreviewMatch | null> => {
      const lookupOutcome = await runAlbumLookup(collection.collectionId, collection.country);
      if (!lookupOutcome) return null;
      const match = pickCandidate(target, lookupOutcome.candidates, target.trusted);
      return match ? matchedResult(match) : null;
    };

    if (initialCollections.length > 0) {
      const firstMatch = await tryCollection(initialCollections[0]);
      if (firstMatch) return firstMatch;
    }

    if (albumLookups < MAX_ALBUM_LOOKUPS) {
      const albumOutcome = await runAlbumSearch();
      if (albumOutcome) {
        const albumCandidates = selectAlbumCandidates(albumOutcome.albums, target);
        for (const albumCandidate of albumCandidates) {
          if (albumLookups >= MAX_ALBUM_LOOKUPS) break;
          if (!canSpendCall()) {
            incomplete = true;
            break;
          }
          const lookupOutcome = await runAlbumLookup(albumCandidate.collectionId!, primaryCountry);
          if (!lookupOutcome) continue;
          const match = pickCandidate(target, lookupOutcome.candidates, target.trusted);
          if (match) return matchedResult(match);
        }
      }
    }
  }

  const fallbackCountries = COUNTRY_FALLBACKS[primaryCountry].slice(0, MAX_REGION_FALLBACKS);
  for (const country of fallbackCountries) {
    const outcome = await runSongSearch(country, SEARCH_LIMIT_FALLBACK);
    if (!outcome) break;
    const match = pickCandidate(target, outcome.candidates, target.trusted);
    if (match) return matchedResult(match);
  }

  return {
    status: failed || incomplete ? 'error' : 'not_found',
  };
}

function cacheKeyPart(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function previewCacheKey(title: string, artist: string, album?: string): string {
  return `${cacheKeyPart(title)}|${cacheKeyPart(artist)}|${cacheKeyPart(album ?? '')}`;
}

function readPreviewCache(key: string): AudioPreviewMatch | undefined {
  const entry = previewCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    previewCache.delete(key);
    return undefined;
  }
  previewCache.delete(key);
  previewCache.set(key, entry);
  return entry.value;
}

function writePreviewCache(key: string, value: AudioPreviewMatch): void {
  if (value.status === 'error') return;
  const ttl = value.status === 'matched' ? PREVIEW_CACHE_POSITIVE_TTL_MS : PREVIEW_CACHE_NEGATIVE_TTL_MS;
  previewCache.delete(key);
  previewCache.set(key, { value, expiresAt: Date.now() + ttl });
  while (previewCache.size > PREVIEW_CACHE_MAX_ENTRIES) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey === undefined) break;
    previewCache.delete(oldestKey);
  }
}

export function clearItunesPreviewCache(): void {
  previewCache.clear();
}

/**
 * Resolve a 30s Apple preview for a track.
 *
 * Latin metadata requires both a strong title match and an explicit artist match.
 * CJK/Hangul metadata keeps an Apple TW relevance fallback because simplified/traditional
 * variants and localized artist names cannot be compared reliably without a conversion table.
 *
 * Total per-track budget defaults to 4.5s and each upstream call to 1.8s. Matching uses at
 * most one primary song search, collection lookups/album search, and two region fallbacks.
 */
export async function findBestAudioPreview(
  title: string,
  artist: string,
  options: FindBestAudioPreviewOptions = {},
): Promise<AudioPreviewMatch> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  const cleanAlbum = options.album?.trim() || undefined;
  if (!cleanTitle || !cleanArtist) return { status: 'not_found' };

  const key = previewCacheKey(cleanTitle, cleanArtist, cleanAlbum);
  const cached = readPreviewCache(key);
  if (cached) return cached;

  const existing = previewInflight.get(key);
  if (existing) return existing;

  const pending = findBestAudioPreviewUncached(cleanTitle, cleanArtist, cleanAlbum, options)
    .catch((): AudioPreviewMatch => ({ status: 'error' }))
    .then((result) => {
      writePreviewCache(key, result);
      return result;
    })
    .finally(() => {
      previewInflight.delete(key);
    });

  previewInflight.set(key, pending);
  return pending;
}
