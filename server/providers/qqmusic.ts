import type { PlaylistImportResult, SearchTrackResult } from '../../src/types/music.js';
import { BROWSER_UA } from './urlUtils.js';

interface QQSongItem {
  id?: number;
  songid?: number;
  mid?: string;
  songmid?: string;
  name?: string;
  songname?: string;
  title?: string;
  singer?: Array<{ name?: string }>;
  album?: { name?: string; mid?: string };
  albumname?: string;
  albummid?: string;
  interval?: number;
}

export function extractQQPlaylistId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const idParam = parsed.searchParams.get('id') || parsed.searchParams.get('disstid');
    if (idParam && /^\d+$/.test(idParam)) return idParam;
    const pathMatch = parsed.pathname.match(/\/playlist\/(\d+)/);
    if (pathMatch) return pathMatch[1];
    const hashMatch = parsed.hash.match(/[?&](?:id|disstid)=(\d+)/);
    if (hashMatch) return hashMatch[1];
  } catch {
    // Fallback regex
  }
  const fallback =
    url.match(/playlist\/(\d+)/i) ||
    url.match(/[?&](?:id|disstid)=(\d+)/i) ||
    url.match(/details\?[^#]*id=(\d+)/i);
  return fallback ? fallback[1] : null;
}

function mapQQSong(song: QQSongItem): SearchTrackResult {
  const albumMid = song.album?.mid || song.albummid || '';
  const coverUrl = albumMid
    ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumMid}.jpg`
    : '';
  const id = song.mid || song.songmid || String(song.id || song.songid || Math.random());
  return {
    id: `qq-${id}`,
    title: (song.title || song.name || song.songname || '未知曲目').trim(),
    artist: (song.singer || []).map((s) => s.name).filter(Boolean).join(' / ') || '未知歌手',
    album: (song.album?.name || song.albumname || undefined)?.trim(),
    coverUrl,
    sourcePlatform: 'qq',
    durationMs: typeof song.interval === 'number' ? song.interval * 1000 : undefined,
  };
}

export async function importQQPlaylist(url: string): Promise<PlaylistImportResult> {
  const disstid = extractQQPlaylistId(url);
  if (!disstid) {
    throw new Error('未能从链接中识别到 QQ 音乐歌单 ID，请粘贴包含 playlist/... 或 id=... 的公开歌单链接');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    // Primary: musicu.fcg uniform_get_Dissinfo
    const payload = {
      req_0: {
        module: 'music.srfDissInfo.aiDissInfo',
        method: 'uniform_get_Dissinfo',
        param: {
          disstid: Number(disstid),
          userinfo: 1,
          tag: 1,
          is_pc: 1,
          song_begin: 0,
          song_num: 120,
        },
      },
      comm: { g_tk: 5381, format: 'json', inCharset: 'utf-8', outCharset: 'utf-8', platform: 'yqq.json' },
    };

    const res = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://y.qq.com/',
        Origin: 'https://y.qq.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (res.ok) {
      const json = (await res.json()) as {
        req_0?: {
          data?: {
            dirinfo?: { title?: string; picurl?: string; songnum?: number };
            songlist?: QQSongItem[];
          };
        };
      };
      const songlist = json.req_0?.data?.songlist;
      if (Array.isArray(songlist) && songlist.length > 0) {
        const dirinfo = json.req_0?.data?.dirinfo;
        return {
          platform: 'qq',
          playlistId: disstid,
          playlistName: dirinfo?.title || 'QQ 音乐歌单',
          coverUrl: dirinfo?.picurl?.replace(/^http:\/\//i, 'https://'),
          trackCount: dirinfo?.songnum || songlist.length,
          tracks: songlist.map(mapQQSong),
        };
      }
    }

    // Fallback: legacy c.y.qq.com JSON endpoint
    const fallbackUrl = `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&disstid=${disstid}&format=json`;
    const fbRes = await fetch(fallbackUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://y.qq.com/',
      },
      signal: controller.signal,
    });
    if (fbRes.ok) {
      const fbJson = (await fbRes.json()) as {
        cdlist?: Array<{
          dissname?: string;
          logo?: string;
          songnum?: number;
          songlist?: QQSongItem[];
        }>;
      };
      const cd = fbJson.cdlist?.[0];
      if (cd && Array.isArray(cd.songlist) && cd.songlist.length > 0) {
        return {
          platform: 'qq',
          playlistId: disstid,
          playlistName: cd.dissname || 'QQ 音乐歌单',
          coverUrl: cd.logo?.replace(/^http:\/\//i, 'https://'),
          trackCount: cd.songnum || cd.songlist.length,
          tracks: cd.songlist.map(mapQQSong),
        };
      }
    }

    throw new Error('未能读取该 QQ 音乐歌单曲目，请确认歌单链接有效且已设为公开');
  } finally {
    clearTimeout(timer);
  }
}
