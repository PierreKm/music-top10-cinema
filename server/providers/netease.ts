import type { PlaylistImportResult, SearchTrackResult } from '../../src/types/music.js';
import { BROWSER_UA } from './urlUtils.js';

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const body = new URLSearchParams({
      id: playlistId,
      n: '1000',
      s: '0',
    });
    const res = await fetch('https://music.163.com/api/v6/playlist/detail', {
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
    const data = (await res.json()) as NeteasePlaylistDetailResp;
    const pl = data.playlist;
    if (!pl) {
      throw new Error('无法读取该网易云歌单，请确认歌单已设为公开');
    }

    let songs: NeteaseSong[] = Array.isArray(pl.tracks) ? [...pl.tracks] : [];
    const trackIds = Array.isArray(pl.trackIds) ? pl.trackIds.map((t) => t.id) : [];

    // Fetch remaining tracks if playlist detail truncated tracks array
    if (trackIds.length > songs.length) {
      const existing = new Set(songs.map((s) => s.id));
      const missingIds = trackIds.filter((id) => !existing.has(id)).slice(0, 100);
      if (missingIds.length > 0) {
        const detailBody = new URLSearchParams({
          c: JSON.stringify(missingIds.map((id) => ({ id }))),
        });
        const detailRes = await fetch('https://music.163.com/api/v3/song/detail', {
          method: 'POST',
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: 'https://music.163.com/',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: detailBody.toString(),
          signal: controller.signal,
        });
        if (detailRes.ok) {
          const detailData = (await detailRes.json()) as NeteaseSongDetailResp;
          if (Array.isArray(detailData.songs)) {
            songs = songs.concat(detailData.songs);
          }
        }
      }
    }

    if (songs.length === 0) {
      throw new Error('该网易云歌单为空或设置了隐私权限');
    }

    // Preserve trackIds order when possible
    const songMap = new Map(songs.map((s) => [s.id, s]));
    const ordered: NeteaseSong[] = [];
    if (trackIds.length > 0) {
      for (const id of trackIds) {
        const found = songMap.get(id);
        if (found) ordered.push(found);
      }
    }
    const finalSongs = (ordered.length > 0 ? ordered : songs).slice(0, 150);

    return {
      platform: 'netease',
      playlistId,
      playlistName: pl.name || '网易云歌单',
      coverUrl: normalizeNeteaseCover(pl.coverImgUrl),
      trackCount: pl.trackCount || finalSongs.length,
      tracks: finalSongs.map(mapNeteaseSong),
    };
  } finally {
    clearTimeout(timer);
  }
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

export async function probeNeteaseAudio(songId: string): Promise<string | undefined> {
  const numericId = songId.match(/netease-(\d+)/)?.[1];
  if (!numericId) return undefined;
  const candidate = `https://music.163.com/song/media/outer/url?id=${numericId}.mp3`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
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
