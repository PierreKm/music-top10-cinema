import type { PlaylistImportResult, SearchTrackResult } from '../../src/types/music.js';
import { BROWSER_UA } from './urlUtils.js';

const MAX_NETEASE_TRACKS = 300;
const NETEASE_DETAIL_CHUNK_SIZE = 100;

interface NeteaseArtist {
  name?: string;
}

interface NeteaseAlbum {
  name?: string;
  picUrl?: string;
}

interface NeteaseSong {
  id: number;
  name: string;
  ar?: NeteaseArtist[];
  artists?: NeteaseArtist[];
  al?: NeteaseAlbum;
  album?: NeteaseAlbum;
  dt?: number;
  duration?: number;
}

interface NeteasePlaylistDetailResp {
  code?: number;
  playlist?: {
    id?: number;
    name?: string;
    coverImgUrl?: string;
    trackCount?: number;
    tracks?: NeteaseSong[];
    trackIds?: Array<{ id: number }>;
  };
}

interface NeteaseSongDetailResp {
  code?: number;
  songs?: NeteaseSong[];
}

interface NeteaseSearchResp {
  code?: number;
  result?: {
    songs?: NeteaseSong[];
  };
}

export function extractNeteasePlaylistId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^\d+$/.test(idParam)) return idParam;
    const hashQuery = parsed.hash.match(/[?&]id=(\d+)/);
    if (hashQuery) return hashQuery[1];
    const pathMatch = parsed.pathname.match(/\/playlist\/(\d+)/);
    if (pathMatch) return pathMatch[1];
  } catch {
    // Fallback regex
  }
  const fallback = url.match(/playlist(?:\/|[?&]id=)(\d+)/i) || url.match(/[?&]id=(\d+)/);
  return fallback ? fallback[1] : null;
}

function normalizeNeteaseCover(url?: string): string {
  if (!url) return '';
  const httpsUrl = url.replace(/^http:\/\//i, 'https://');
  return httpsUrl.includes('?param=') ? httpsUrl : `${httpsUrl}?param=600y600`;
}

async function postNeteaseJson<T>(
  path: string,
  body: URLSearchParams,
  timeoutMs = 12000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://music.163.com${path}`, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://music.163.com/',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`网易云接口返回异常状态 (${res.status})`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function mapNeteaseSong(song: NeteaseSong): SearchTrackResult {
  const artistList = song.ar || song.artists || [];
  const albumObj = song.al || song.album;
  return {
    id: `netease-${song.id}`,
    title: song.name?.trim() || '未知曲目',
    artist: artistList.map((a) => a.name).filter(Boolean).join(' / ') || '未知歌手',
    album: albumObj?.name?.trim(),
    coverUrl: normalizeNeteaseCover(albumObj?.picUrl),
    sourcePlatform: 'netease',
    durationMs: song.dt ?? song.duration,
  };
}

export async function importNeteasePlaylist(url: string): Promise<PlaylistImportResult> {
  const playlistId = extractNeteasePlaylistId(url);
  if (!playlistId) {
    throw new Error('未能从链接中识别到网易云歌单 ID，请粘贴包含 playlist?id=... 的公开歌单链接');
  }

  const data = await postNeteaseJson<NeteasePlaylistDetailResp>(
    '/api/v6/playlist/detail',
    new URLSearchParams({ id: playlistId, n: '1000', s: '0' }),
  );
  const pl = data.playlist;
  if (!pl) {
    throw new Error('无法读取该网易云歌单，请确认歌单已设为公开');
  }

  const initialSongs: NeteaseSong[] = Array.isArray(pl.tracks) ? [...pl.tracks] : [];
  const trackIds = Array.isArray(pl.trackIds) ? pl.trackIds.map((t) => t.id) : [];
  const totalTrackCount = pl.trackCount || trackIds.length || initialSongs.length;

  // Playlist detail only returns the first few tracks plus every track id. Follow the
  // authoritative trackIds order and fetch remaining details in chunks of 100; the old
  // implementation only fetched the first 100 missing ids and then dropped the rest.
  // The service limit is intentionally 300 tracks (UI shows a notice when the playlist is
  // larger). v3 detail omits some songs that the legacy detail endpoint still returns,
  // so any ids left over get one bounded legacy-endpoint fallback pass below.
  const orderedIds =
    trackIds.length > 0
      ? trackIds.slice(0, MAX_NETEASE_TRACKS)
      : initialSongs.slice(0, MAX_NETEASE_TRACKS).map((song) => song.id);
  const songMap = new Map<number, NeteaseSong>(initialSongs.map((song) => [song.id, song]));
  const missingIds = orderedIds.filter((id) => !songMap.has(id));

  for (let offset = 0; offset < missingIds.length; offset += NETEASE_DETAIL_CHUNK_SIZE) {
    const chunk = missingIds.slice(offset, offset + NETEASE_DETAIL_CHUNK_SIZE);
    const detailBody = new URLSearchParams({
      c: JSON.stringify(chunk.map((id) => ({ id }))),
    });
    try {
      const detailData = await postNeteaseJson<NeteaseSongDetailResp>(
        '/api/v3/song/detail',
        detailBody,
      );
      if (Array.isArray(detailData.songs)) {
        for (const song of detailData.songs) {
          songMap.set(song.id, song);
        }
      }
    } catch (err) {
      console.warn('[netease] detail chunk failed:', err);
    }
  }

  // Some tracks are returned by the legacy song-detail endpoint but omitted (code 404)
  // by /api/v3/song/detail when requested in bulk. Fall back only for the leftovers.
  const remainingIds = orderedIds.filter((id) => !songMap.has(id));
  for (let offset = 0; offset < remainingIds.length; offset += NETEASE_DETAIL_CHUNK_SIZE) {
    const chunk = remainingIds.slice(offset, offset + NETEASE_DETAIL_CHUNK_SIZE);
    const legacyBody = new URLSearchParams({
      ids: JSON.stringify(chunk),
    });
    try {
      const legacyData = await postNeteaseJson<NeteaseSongDetailResp>(
        '/api/song/detail/',
        legacyBody,
      );
      if (Array.isArray(legacyData.songs)) {
        for (const song of legacyData.songs) {
          songMap.set(song.id, song);
        }
      }
    } catch (err) {
      console.warn('[netease] legacy detail chunk failed:', err);
    }
  }

  let finalSongs = orderedIds
    .map((id) => songMap.get(id))
    .filter((song): song is NeteaseSong => Boolean(song));
  if (finalSongs.length === 0) {
    finalSongs = initialSongs.slice(0, MAX_NETEASE_TRACKS);
  }

  if (finalSongs.length === 0) {
    throw new Error('该网易云歌单为空或设置了隐私权限');
  }

  return {
    platform: 'netease',
    playlistId,
    playlistName: pl.name || '网易云歌单',
    coverUrl: normalizeNeteaseCover(pl.coverImgUrl),
    trackCount: totalTrackCount,
    tracks: finalSongs.map(mapNeteaseSong),
  };
}

export async function searchNetease(query: string, limit = 12): Promise<SearchTrackResult[]> {
  if (!query.trim()) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const body = new URLSearchParams({
      s: query,
      type: '1',
      limit: String(limit),
      offset: '0',
    });
    const res = await fetch('https://music.163.com/api/cloudsearch/pc', {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://music.163.com/',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as NeteaseSearchResp;
    const songs = data.result?.songs;
    if (!Array.isArray(songs)) return [];
    return songs.map(mapNeteaseSong);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function probeNeteaseAudio(
  songId: string,
  timeoutMs = 4500,
): Promise<string | undefined> {
  const numericId = songId.match(/netease-(\d+)/)?.[1];
  if (!numericId) return undefined;
  const candidate = `https://music.163.com/song/media/outer/url?id=${numericId}.mp3`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(200, timeoutMs));
  try {
    const res = await fetch(candidate, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        Range: 'bytes=0-1023',
        Referer: 'https://music.163.com/',
      },
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.startsWith('audio/')) {
      return candidate;
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
