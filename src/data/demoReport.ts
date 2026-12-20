import type { Top10Report, TrackItem } from '../types/music';
import { getFallbackPalette } from '../utils/colorPalette';

export const DEMO_REPORT_ID = 'demo-2026';

const BASE_DEMO_TRACKS: TrackItem[] = [
  {
    id: 'demo-1',
    rank: 1,
    title: 'Pink + White',
    artist: 'Frank Ocean',
    album: 'Blonde',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#0f0a17', '#ec4899', '#6366f1', '#fde6f3'],
  },
  {
    id: 'demo-2',
    rank: 2,
    title: '爱爱爱',
    artist: '方大同',
    album: '爱爱爱 This Love',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#130b08', '#e87938', '#9a3412', '#fed7aa'],
  },
  {
    id: 'demo-3',
    rank: 3,
    title: 'BIRDS OF A FEATHER',
    artist: 'Billie Eilish',
    album: 'HIT ME HARD AND SOFT',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#061018', '#1d4ed8', '#06b6d4', '#bae6fd'],
  },
  {
    id: 'demo-4',
    rank: 4,
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#140d0a', '#b45309', '#d97706', '#fde68a'],
  },
  {
    id: 'demo-5',
    rank: 5,
    title: 'Instant Crush',
    artist: 'Daft Punk / Julian Casablancas',
    album: 'Random Access Memories',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#0c0a12', '#a855f7', '#ec4899', '#f5d0fe'],
  },
  {
    id: 'demo-6',
    rank: 6,
    title: 'My Jinji',
    artist: '落日飞车 Sunset Rollercoaster',
    album: 'Jinji Kikko',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#150910', '#e11d48', '#fb923c', '#fecdd3'],
  },
  {
    id: 'demo-7',
    rank: 7,
    title: 'First Love',
    artist: '宇多田光 Hikaru Utada',
    album: 'First Love',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#081113', '#0ea5e9', '#14b8a6', '#ccfbf1'],
  },
  {
    id: 'demo-8',
    rank: 8,
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    album: 'After Hours',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#160609', '#ef4444', '#f59e0b', '#fecaca'],
  },
  {
    id: 'demo-9',
    rank: 9,
    title: '普通朋友',
    artist: '陶喆',
    album: 'I\'m OK',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: ['#091210', '#10b981', '#2563eb', '#a7f3d0'],
  },
  {
    id: 'demo-10',
    rank: 10,
    title: '单车',
    artist: '陈奕迅',
    album: 'Shall We Dance? Shall We Talk!',
    coverUrl: '',
    sourcePlatform: 'itunes',
    palette: getFallbackPalette(0),
  },
];

const DEMO_CACHE_KEY = 'music_top10_demo_hydrated_v2';
let inflightDemoPromise: Promise<Top10Report> | null = null;

export function getInitialDemoReport(): Top10Report {
  return {
    id: DEMO_REPORT_ID,
    year: 2026,
    curatorName: 'MIDNIGHT CURATOR',
    stageMode: 'story-cinema',
    tracks: BASE_DEMO_TRACKS.map((t) => ({ ...t })),
    createdAt: '2026-12-19T12:00:00.000Z',
  };
}

export async function hydrateDemoReport(): Promise<Top10Report> {
  if (inflightDemoPromise) return inflightDemoPromise;
  inflightDemoPromise = doHydrateDemoReport().finally(() => {
    inflightDemoPromise = null;
  });
  return inflightDemoPromise;
}

async function doHydrateDemoReport(): Promise<Top10Report> {
  const base = getInitialDemoReport();
  try {
    const cachedRaw = localStorage.getItem(DEMO_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw) as { ts: number; report: Top10Report };
      if (Date.now() - cached.ts < 1000 * 60 * 60 * 6 && cached.report?.tracks?.length === 10) {
        return cached.report;
      }
    }
  } catch {
    // Ignore cache errors
  }

  try {
    const res = await fetch('/api/audio/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tracks: base.tracks.map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.artist,
          album: t.album,
          sourcePlatform: t.sourcePlatform,
        })),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        results: Array<{ id?: string; previewUrl?: string; coverUrl?: string }>;
      };
      const enriched: Top10Report = {
        ...base,
        tracks: base.tracks.map((track, idx) => {
          const hit = data.results[idx];
          return {
            ...track,
            coverUrl: hit?.coverUrl || track.coverUrl,
            previewUrl: hit?.previewUrl || track.previewUrl,
          };
        }),
      };
      try {
        localStorage.setItem(DEMO_CACHE_KEY, JSON.stringify({ ts: Date.now(), report: enriched }));
      } catch {
        // Ignore storage quota
      }
      return enriched;
    }
  } catch {
    // Return base report offline gracefully
  }
  return base;
}
