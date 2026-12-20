export type MusicPlatform = 'netease' | 'qq' | 'apple' | 'itunes' | 'custom';

export type PaletteColors = [string, string, string, string];
// [deepBg, vibrantFluid, secondaryGlow, brightAccent]

export interface TrackItem {
  id: string;
  rank: number; // 1..10 (1 is Track of the Year)
  title: string;
  artist: string;
  album?: string;
  coverUrl: string;
  previewUrl?: string;
  sourcePlatform: MusicPlatform;
  palette?: PaletteColors;
  paletteVersion?: number;
}

export interface SearchTrackResult {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl: string;
  previewUrl?: string;
  sourcePlatform: MusicPlatform;
  durationMs?: number;
}

export interface PlaylistImportResult {
  platform: Exclude<MusicPlatform, 'custom' | 'itunes'>;
  playlistId: string;
  playlistName: string;
  coverUrl?: string;
  trackCount: number;
  tracks: SearchTrackResult[];
}

export interface Top10Report {
  id: string;
  year: number;
  curatorName: string;
  stageMode: 'story-cinema'; // Extensible for future 'retro-cassette'
  tracks: TrackItem[]; // Exactly 10 tracks sorted by rank 1..10
  createdAt: string;
}
