import type { PlaylistImportResult, SearchTrackResult } from '../../src/types/music.js';
import { assertPublicHost, BROWSER_UA, isSafePlaylistUrl } from './urlUtils.js';

export function extractApplePlaylistId(url: string): string | null {
  const match = url.match(/(pl\.[a-zA-Z0-9._-]+)/);
  return match ? match[1] : null;
}

function formatAppleArtwork(rawUrl?: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .replace('{w}', '600')
    .replace('{h}', '600')
    .replace('{f}', 'jpg')
    .replace(/\d+x\d+bb\.(jpg|png|webp)/i, '600x600bb.jpg');
}

function collectTracksFromObject(node: unknown, out: SearchTrackResult[], seen: Set<string>, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 14 || out.length >= 150) return;

  if (Array.isArray(node)) {
    for (const item of node) collectTracksFromObject(item, out, seen, depth + 1);
    return;
  }

  const obj = node as Record<string, unknown>;

  // Shape 1: Apple Music serialized-server-data trackLockup item
  if (
    typeof obj.title === 'string' &&
    obj.contentDescriptor &&
    typeof obj.contentDescriptor === 'object' &&
    Array.isArray(obj.subtitleLinks)
  ) {
    const desc = obj.contentDescriptor as Record<string, unknown>;
    const kind = String(desc.kind || '');
    if (kind === 'song' || (typeof desc.url === 'string' && desc.url.includes('/song/'))) {
      const title = obj.title.trim();
      const artist = (obj.subtitleLinks as Array<{ title?: string }>)
        .map((s) => s.title)
        .filter(Boolean)
        .join(' / ');
      const albumLink = Array.isArray(obj.tertiaryLinks)
        ? (obj.tertiaryLinks as Array<{ title?: string }>)[0]?.title
        : undefined;
      const artwork = (obj.artwork as { dictionary?: { url?: string } } | undefined)?.dictionary?.url;
      const previewUrl =
        typeof (obj.playAction as { previewUrl?: string } | undefined)?.previewUrl === 'string'
          ? (obj.playAction as { previewUrl?: string }).previewUrl
          : undefined;
      const dedupeKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      if (title && !seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        out.push({
          id: `apple-${String(desc.identifiers && (desc.identifiers as { storeAdamID?: string }).storeAdamID || out.length)}`,
          title,
          artist: artist || 'Unknown Artist',
          album: albumLink,
          coverUrl: formatAppleArtwork(artwork),
          previewUrl,
          sourcePlatform: 'apple',
        });
      }
      return;
    }
  }

  // Shape 2: Apple Music catalog API style attributes object
  if (obj.type === 'songs' && obj.attributes && typeof obj.attributes === 'object') {
    const attr = obj.attributes as Record<string, unknown>;
    if (typeof attr.name === 'string' && typeof attr.artistName === 'string') {
      const title = attr.name.trim();
      const artist = attr.artistName.trim();
      const dedupeKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        const artUrl = (attr.artwork as { url?: string } | undefined)?.url;
        const previews = Array.isArray(attr.previews) ? (attr.previews as Array<{ url?: string }>) : [];
        out.push({
          id: `apple-${String(obj.id || out.length)}`,
          title,
          artist,
          album: typeof attr.albumName === 'string' ? attr.albumName : undefined,
          coverUrl: formatAppleArtwork(artUrl),
          previewUrl: previews[0]?.url,
          sourcePlatform: 'apple',
          durationMs: typeof attr.durationInMillis === 'number' ? attr.durationInMillis : undefined,
        });
      }
      return;
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectTracksFromObject(val, out, seen, depth + 1);
    }
  }
}

export function parseApplePlaylistHtml(html: string, url: string): PlaylistImportResult {
  const playlistId = extractApplePlaylistId(url) || 'apple-playlist';
  const tracks: SearchTrackResult[] = [];
  const seen = new Set<string>();
  let playlistName = 'Apple Music 歌单';
  let playlistCover: string | undefined;

  const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (titleMatch) {
    playlistName = titleMatch[1].replace(/\s*[-–|]\s*Apple Music.*$/i, '').trim();
  }
  const coverMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (coverMatch) {
    playlistCover = formatAppleArtwork(coverMatch[1]);
  }

  // Primary: serialized-server-data JSON script
  const serverDataMatch = html.match(
    /<script[^>]*id=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (serverDataMatch) {
    try {
      const json = JSON.parse(serverDataMatch[1]) as unknown;
      collectTracksFromObject(json, tracks, seen);
    } catch {
      // Fall through to JSON-LD
    }
  }

  // Fallback: JSON-LD MusicPlaylist schema
  if (tracks.length === 0) {
    const ldMatches = html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    );
    for (const m of ldMatches) {
      try {
        const json = JSON.parse(m[1]) as {
          name?: string;
          track?: Array<{
            name?: string;
            byArtist?: { name?: string } | Array<{ name?: string }>;
          }>;
        };
        if (json.name && playlistName === 'Apple Music 歌单') {
          playlistName = json.name;
        }
        if (Array.isArray(json.track)) {
          json.track.forEach((tr, idx) => {
            if (!tr.name) return;
            const artist = Array.isArray(tr.byArtist)
              ? tr.byArtist.map((a) => a.name).filter(Boolean).join(' / ')
              : tr.byArtist?.name || 'Unknown Artist';
            const key = `${tr.name.toLowerCase()}::${artist.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              tracks.push({
                id: `apple-ld-${idx}`,
                title: tr.name,
                artist,
                coverUrl: playlistCover || '',
                sourcePlatform: 'apple',
              });
            }
          });
        }
      } catch {
        continue;
      }
    }
  }

  if (tracks.length === 0) {
    throw new Error('未能从 Apple Music 歌单页面解析到曲目，请确认链接为公开歌单');
  }

  return {
    platform: 'apple',
    playlistId,
    playlistName,
    coverUrl: playlistCover,
    trackCount: tracks.length,
    tracks,
  };
}

export async function importApplePlaylist(url: string): Promise<PlaylistImportResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    let current = isSafePlaylistUrl(url);
    if (!current) {
      throw new Error('不支持的 Apple Music 歌单链接');
    }

    let res: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      if (!(await assertPublicHost(current.hostname))) {
        throw new Error('已阻止不安全的歌单地址');
      }
      const attempt = await fetch(current.toString(), {
        redirect: 'manual',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: controller.signal,
      });
      if (attempt.status >= 300 && attempt.status < 400) {
        attempt.body?.cancel().catch(() => {});
        const loc = attempt.headers.get('location');
        if (!loc) {
          throw new Error('Apple Music 歌单重定向无效');
        }
        const nextSafe = isSafePlaylistUrl(new URL(loc, current).toString());
        if (!nextSafe) {
          throw new Error('已阻止不安全的歌单重定向');
        }
        current = nextSafe;
        continue;
      }
      res = attempt;
      break;
    }

    if (!res) {
      throw new Error('Apple Music 歌单重定向次数过多');
    }
    if (!res.ok) {
      throw new Error(`Apple Music 页面返回异常状态 (${res.status})`);
    }
    const html = await res.text();
    return parseApplePlaylistHtml(html, current.toString());
  } finally {
    clearTimeout(timer);
  }
}
