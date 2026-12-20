import type { TrackItem } from '../src/types/music.js';
import { findBestAudioPreview, type PreviewMatchStatus } from './providers/itunes.js';
import { probeNeteaseAudio } from './providers/netease.js';

export interface ResolvedPreviewResult {
  id?: string;
  previewUrl?: string;
  coverUrl?: string;
  status: PreviewMatchStatus;
}

export interface ResolvePreviewOptions {
  concurrency?: number;
  perTrackTimeoutMs?: number;
  totalTimeoutMs?: number;
}

const DEFAULT_CONCURRENCY = 4;
const DEFAULT_PER_TRACK_TIMEOUT_MS = 4500;
const DEFAULT_TOTAL_TIMEOUT_MS = 6000;
const MIN_START_BUDGET_MS = 300;

async function resolveOneTrack(
  track: Partial<TrackItem>,
  timeoutMs: number,
): Promise<ResolvedPreviewResult> {
  const title = String(track.title ?? '').trim();
  const artist = String(track.artist ?? '').trim();
  if (!title || !artist) {
    return { id: track.id, status: 'not_found' };
  }

  const deadline = Date.now() + timeoutMs;
  const album = track.album?.trim() || undefined;
  const match = await findBestAudioPreview(title, artist, {
    album,
    totalTimeoutMs: timeoutMs,
    stepTimeoutMs: Math.min(1800, timeoutMs),
  });

  let previewUrl = match.previewUrl;
  let status = match.status;

  // Keep the existing NetEase outer-URL fallback for missing NetEase previews, but only
  // when the Apple resolution left enough of this track's budget for a bounded probe.
  if (!previewUrl && track.sourcePlatform === 'netease' && track.id) {
    const probeBudget = Math.min(1400, deadline - Date.now() - 50);
    if (probeBudget >= 250) {
      const outerPreview = await probeNeteaseAudio(track.id, probeBudget);
      if (outerPreview) {
        previewUrl = outerPreview;
        status = 'matched';
      }
    }
  }

  return {
    id: track.id,
    previewUrl,
    coverUrl: track.coverUrl || match.coverUrl || undefined,
    status,
  };
}

/**
 * Resolve previews for a batch of tracks with bounded concurrency and wall-clock time.
 *
 * Existing preview URLs are returned immediately. Any track that could not be started or
 * finished within the total budget is marked as `error`, never as a negative `not_found`
 * result, so it can be retried later and is not poisoned in the provider cache.
 */
export async function resolveTrackPreviews(
  tracks: Array<Partial<TrackItem>>,
  options: ResolvePreviewOptions = {},
): Promise<ResolvedPreviewResult[]> {
  if (tracks.length === 0) return [];

  const results: Array<ResolvedPreviewResult | undefined> = new Array(tracks.length);
  const totalTimeoutMs = Math.max(300, options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS);
  const perTrackTimeoutMs = Math.max(300, options.perTrackTimeoutMs ?? DEFAULT_PER_TRACK_TIMEOUT_MS);
  const concurrency = Math.max(1, Math.min(options.concurrency ?? DEFAULT_CONCURRENCY, tracks.length));
  const overallDeadline = Date.now() + totalTimeoutMs;
  let cursor = 0;

  const worker = async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= tracks.length) return;
      const track = tracks[index];
      const existingPreview = typeof track.previewUrl === 'string' ? track.previewUrl.trim() : '';
      if (existingPreview) {
        results[index] = {
          id: track.id,
          previewUrl: existingPreview,
          coverUrl: track.coverUrl,
          status: 'matched',
        };
        continue;
      }

      const budget = Math.min(perTrackTimeoutMs, overallDeadline - Date.now());
      if (budget < MIN_START_BUDGET_MS) continue;
      results[index] = await resolveOneTrack(track, budget);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results.map(
    (result, index) => result ?? { id: tracks[index]?.id, status: 'error' as const },
  );
}
