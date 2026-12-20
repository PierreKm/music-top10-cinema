import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowLeft,
  Check,
  Disc3,
  GripVertical,
  Link2,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  VolumeX,
} from 'lucide-react';
import type {
  PlaylistImportResult,
  SearchTrackResult,
  Top10Report,
  TrackItem,
} from '../../types/music';
import { audioEngine } from '../../utils/audioEngine';
import { CURRENT_PALETTE_VERSION, extractPaletteFromCover } from '../../utils/colorPalette';
import { getProxiedImageUrl } from '../../utils/mediaUrl';
import { AnimatedCircularProgressBar } from '../ui/AnimatedCircularProgressBar';
import { ShimmerButton } from '../ui/ShimmerButton';

interface CreatorStudioProps {
  onBackHome: () => void;
  onReportCreated: (report: Top10Report) => void;
}

const PLATFORM_LABEL: Record<string, string> = {
  netease: '网易云',
  qq: 'QQ音乐',
  apple: 'Apple',
  itunes: '试听库',
  custom: '自定义',
};

type PreviewActionState = 'idle' | 'matching' | 'not_found';

type PreviewResolveStatus = 'matched' | 'not_found' | 'error';

interface PreviewResolveResult {
  id?: string;
  previewUrl?: string;
  coverUrl?: string;
  status?: PreviewResolveStatus;
}

const AUTO_PREVIEW_BATCH_SIZE = 8;

function previewActionStateFor(
  track: { id: string; previewUrl?: string },
  matchingIds: Set<string>,
  unavailableIds: Set<string>,
): PreviewActionState {
  if (track.previewUrl) return 'idle';
  if (matchingIds.has(track.id)) return 'matching';
  if (unavailableIds.has(track.id)) return 'not_found';
  return 'idle';
}

function mergePreviewResult<T extends { id: string; previewUrl?: string; coverUrl: string }>(
  track: T,
  hit: PreviewResolveResult | undefined,
): T {
  if (!hit) return track;
  const previewUrl = track.previewUrl || hit.previewUrl;
  const coverUrl = track.coverUrl || hit.coverUrl || '';
  if (previewUrl === track.previewUrl && coverUrl === track.coverUrl) return track;
  return { ...track, previewUrl, coverUrl } as T;
}

function TrackPreviewButton({
  hasPreview,
  isPlaying,
  actionState,
  compact = false,
  onTogglePlay,
  onRequestPreview,
}: {
  hasPreview: boolean;
  isPlaying: boolean;
  actionState: PreviewActionState;
  compact?: boolean;
  onTogglePlay: () => void;
  onRequestPreview: () => void;
}) {
  const sizeClass = compact ? 'h-7 w-7' : 'h-8 w-8';
  const iconClass = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const base = `flex shrink-0 items-center justify-center rounded-full border transition ${sizeClass}`;

  if (hasPreview) {
    return (
      <button
        type="button"
        onClick={onTogglePlay}
        className={`${base} ${
          isPlaying
            ? 'border-white bg-white text-black'
            : 'border-white/15 text-white/65 hover:border-white/40 hover:text-white'
        }`}
        aria-label={isPlaying ? '暂停试听' : '试听'}
      >
        {isPlaying ? (
          <Pause className={iconClass} />
        ) : (
          <Play className={`${iconClass} translate-x-[0.5px]`} />
        )}
      </button>
    );
  }

  if (actionState === 'matching') {
    return (
      <button
        type="button"
        disabled
        className={`${base} cursor-wait border-white/10 text-white/45`}
        aria-label="正在匹配试听"
        title="正在匹配试听"
      >
        <Loader2 className={`${iconClass} animate-spin`} />
      </button>
    );
  }

  if (actionState === 'not_found') {
    return (
      <button
        type="button"
        disabled
        className={`${base} cursor-not-allowed border-white/8 text-white/25`}
        aria-label="已查无试听"
        title="已查无试听"
      >
        <VolumeX className={iconClass} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onRequestPreview}
      className={`${base} border-white/15 text-white/70 hover:border-white/40 hover:text-white`}
      aria-label="匹配试听"
      title="匹配试听"
    >
      <Music2 className={iconClass} />
    </button>
  );
}

function SortableRankRow({
  track,
  index,
  playingId,
  previewActionState,
  onToggleAudition,
  onRequestPreview,
  onRemove,
}: {
  track: TrackItem;
  index: number;
  playingId: string | null;
  previewActionState: PreviewActionState;
  onToggleAudition: (t: TrackItem) => void;
  onRequestPreview: (t: TrackItem) => void;
  onRemove: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: track.id,
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : transition,
    willChange: isDragging ? 'transform' : undefined,
  };

  const isNo1 = index === 0;
  const isPlaying = playingId === track.id;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
        isDragging
          ? 'relative z-30 border-white/45 bg-[#1e1e26] shadow-2xl'
          : isNo1
            ? 'border-amber-200/35 bg-white/[0.08] transition-colors'
            : 'border-white/10 bg-white/[0.03] transition-colors hover:border-white/22 hover:bg-white/[0.06]'
      }`}
    >
      <button
        {...attributes}
        {...listeners}
        data-drag-handle="true"
        className="-ml-1 flex h-10 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-white/40 transition-colors hover:text-white/85 active:cursor-grabbing active:bg-white/10 active:text-white"
        aria-label="拖拽排序"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <span
        className={`font-mono-num w-6 text-center text-sm font-semibold ${
          isNo1 ? 'text-amber-200' : 'text-white/50'
        }`}
      >
        {String(index + 1).padStart(2, '0')}
      </span>

      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-white/10">
        {track.coverUrl ? (
          <img
            src={getProxiedImageUrl(track.coverUrl)}
            alt={track.title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-white/35">
            <Disc3 className="h-5 w-5" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-medium text-white">{track.title}</p>
          {isNo1 && (
            <span className="shrink-0 rounded bg-amber-200/15 px-1.5 py-0.5 text-[9px] font-medium tracking-wider text-amber-200 uppercase">
              TOP 1
            </span>
          )}
        </div>
        <p className="truncate text-xs text-white/55">{track.artist}</p>
      </div>

      <TrackPreviewButton
        hasPreview={Boolean(track.previewUrl)}
        isPlaying={isPlaying}
        actionState={previewActionState}
        compact
        onTogglePlay={() => onToggleAudition(track)}
        onRequestPreview={() => onRequestPreview(track)}
      />

      <button
        onClick={() => onRemove(track.id)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/35 transition hover:bg-rose-500/20 hover:text-rose-300"
        aria-label="移除"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function CreatorStudio({ onBackHome, onReportCreated }: CreatorStudioProps) {
  const [sourceTab, setSourceTab] = useState<'import' | 'search' | 'custom'>('import');
  const [playlistInput, setPlaylistInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importedPlaylist, setImportedPlaylist] = useState<PlaylistImportResult | null>(null);
  const [importFilter, setImportFilter] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchTrackResult[]>([]);

  const [customTitle, setCustomTitle] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [customAlbum, setCustomAlbum] = useState('');
  const [customCoverUrl, setCustomCoverUrl] = useState('');
  const [customAudioUrl, setCustomAudioUrl] = useState('');

  const [curatorName, setCuratorName] = useState('');
  const [year, setYear] = useState(2026);
  const [selectedTracks, setSelectedTracks] = useState<TrackItem[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [matchingPreviewIds, setMatchingPreviewIds] = useState<Set<string>>(() => new Set());
  const [unavailablePreviewIds, setUnavailablePreviewIds] = useState<Set<string>>(() => new Set());
  const [previewNotice, setPreviewNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitStep, setSubmitStep] = useState('');
  const [submitProgress, setSubmitProgress] = useState(0);
  const [submitError, setSubmitError] = useState('');

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const inflightPreviewIdsRef = useRef<Set<string>>(new Set());
  const previewNoticeTimerRef = useRef<number | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 0, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Stop audition preview when leaving studio
  useEffect(() => {
    return () => {
      audioEngine.stop();
      if (previewNoticeTimerRef.current !== null) {
        window.clearTimeout(previewNoticeTimerRef.current);
      }
    };
  }, []);

  const announcePreviewNotice = (message: string) => {
    setPreviewNotice(message);
    if (previewNoticeTimerRef.current !== null) {
      window.clearTimeout(previewNoticeTimerRef.current);
      previewNoticeTimerRef.current = null;
    }
    if (message) {
      previewNoticeTimerRef.current = window.setTimeout(() => {
        setPreviewNotice('');
        previewNoticeTimerRef.current = null;
      }, 4500);
    }
  };

  const resolvePreviewTracks = async (
    tracks: Array<SearchTrackResult | TrackItem>,
  ): Promise<Array<{ id: string; previewUrl: string }>> => {
    const candidates = tracks.filter(
      (track) =>
        !track.previewUrl &&
        !inflightPreviewIdsRef.current.has(track.id) &&
        !unavailablePreviewIds.has(track.id),
    );
    if (candidates.length === 0) return [];

    for (const track of candidates) inflightPreviewIdsRef.current.add(track.id);
    setMatchingPreviewIds((prev) => new Set([...prev, ...candidates.map((track) => track.id)]));

    try {
      const res = await fetch('/api/audio/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tracks: candidates.map((track) => ({
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            sourcePlatform: track.sourcePlatform,
            coverUrl: track.coverUrl,
          })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        results?: PreviewResolveResult[];
        error?: string;
      };
      if (!res.ok) {
        announcePreviewNotice(
          res.status === 429
            ? data.error || '试听匹配过于频繁，请稍后再试'
            : data.error || '试听匹配暂时失败，请稍后重试',
        );
        return [];
      }

      const results = Array.isArray(data.results) ? data.results : [];
      const byId = new Map<string, PreviewResolveResult>();
      results.forEach((result, index) => {
        const id = result.id || candidates[index]?.id;
        if (id) byId.set(id, result);
      });

      const notFoundIds: string[] = [];
      let itemErrors = 0;
      candidates.forEach((track, index) => {
        const result = results[index] || byId.get(track.id);
        if (!result) {
          itemErrors += 1;
          return;
        }
        if (result.previewUrl) return;
        if (result.status === 'error') itemErrors += 1;
        else notFoundIds.push(track.id);
      });

      if (notFoundIds.length > 0) {
        setUnavailablePreviewIds((prev) => {
          const next = new Set(prev);
          for (const id of notFoundIds) next.add(id);
          return next;
        });
      }
      if (itemErrors > 0) {
        announcePreviewNotice('部分歌曲试听匹配失败，可稍后再试');
      }

      setImportedPlaylist((prev) =>
        prev
          ? {
              ...prev,
              tracks: prev.tracks.map((track) => mergePreviewResult(track, byId.get(track.id))),
            }
          : prev,
      );
      setSearchResults((prev) => prev.map((track) => mergePreviewResult(track, byId.get(track.id))));
      setSelectedTracks((prev) => prev.map((track) => mergePreviewResult(track, byId.get(track.id))));

      return candidates.flatMap((track, index) => {
        const result = results[index] || byId.get(track.id);
        return result?.previewUrl ? [{ id: track.id, previewUrl: result.previewUrl }] : [];
      });
    } catch {
      announcePreviewNotice('试听匹配暂时失败，请稍后重试');
      return [];
    } finally {
      for (const track of candidates) inflightPreviewIdsRef.current.delete(track.id);
      setMatchingPreviewIds((prev) => {
        const next = new Set(prev);
        for (const track of candidates) next.delete(track.id);
        return next;
      });
    }
  };

  // Debounced live single-track search
  useEffect(() => {
    if (sourceTab !== 'search') return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = (await res.json()) as { tracks: SearchTrackResult[] };
          setSearchResults(data.tracks || []);
        }
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 380);
    return () => clearTimeout(timer);
  }, [searchQuery, sourceTab]);

  const handleImportPlaylist = async () => {
    if (!playlistInput.trim()) return;
    setImporting(true);
    setImportError('');
    try {
      const res = await fetch('/api/playlist/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: playlistInput.trim() }),
      });
      const data = (await res.json()) as PlaylistImportResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || '歌单解析失败');
      }
      setImportedPlaylist(data);
      setImportFilter('');

      const autoPreviewCandidates = (data.tracks || [])
        .filter((track) => !track.previewUrl)
        .slice(0, AUTO_PREVIEW_BATCH_SIZE);
      if (autoPreviewCandidates.length > 0) {
        void resolvePreviewTracks(autoPreviewCandidates);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入失败，请确认链接有效且歌单已公开');
      setImportedPlaylist(null);
    } finally {
      setImporting(false);
    }
  };

  const selectedKeySet = useMemo(() => {
    return new Set(selectedTracks.map((t) => `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`));
  }, [selectedTracks]);

  const addTrack = (item: SearchTrackResult) => {
    if (selectedTracks.length >= 10) return;
    const key = `${item.title.toLowerCase()}::${item.artist.toLowerCase()}`;
    if (selectedKeySet.has(key)) return;
    const nextRank = selectedTracks.length + 1;
    const newItem: TrackItem = {
      id: `${item.id}-${Date.now().toString(36).slice(-3)}`,
      rank: nextRank,
      title: item.title,
      artist: item.artist,
      album: item.album,
      coverUrl: item.coverUrl,
      previewUrl: item.previewUrl,
      sourcePlatform: item.sourcePlatform,
    };
    const sourceUnavailable = !item.previewUrl && unavailablePreviewIds.has(item.id);
    setSelectedTracks((prev) => [...prev, newItem]);

    if (sourceUnavailable) {
      setUnavailablePreviewIds((prev) => new Set(prev).add(newItem.id));
    } else if (!newItem.previewUrl) {
      void resolvePreviewTracks([newItem]);
    }
  };

  const handleAddCustom = () => {
    if (!customTitle.trim() || !customArtist.trim() || selectedTracks.length >= 10) return;
    addTrack({
      id: `custom-${Date.now().toString(36)}`,
      title: customTitle.trim(),
      artist: customArtist.trim(),
      album: customAlbum.trim() || undefined,
      coverUrl: customCoverUrl.trim(),
      previewUrl: customAudioUrl.trim() || undefined,
      sourcePlatform: 'custom',
    });
    setCustomTitle('');
    setCustomArtist('');
    setCustomAlbum('');
    setCustomCoverUrl('');
    setCustomAudioUrl('');
  };

  const handleCoverUpload = (file?: File) => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const side = Math.min(iw, ih);
          const sx = (iw - side) * 0.5;
          const sy = (ih - side) * 0.5;
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          setCustomCoverUrl(canvas.toDataURL('image/jpeg', 0.82));
          URL.revokeObjectURL(objectUrl);
          return;
        }
      } catch {
        // Fall through to raw DataURL fallback
      }
      URL.revokeObjectURL(objectUrl);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setCustomCoverUrl(reader.result);
      };
      reader.readAsDataURL(file);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setCustomCoverUrl(reader.result);
      };
      reader.readAsDataURL(file);
    };
    img.src = objectUrl;
  };

  const handleAudioUpload = (file?: File) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setCustomAudioUrl(url);
  };

  const handleToggleAudition = (item: { id: string; previewUrl?: string }) => {
    if (!item.previewUrl) return;
    if (playingId === item.id) {
      audioEngine.stop();
      setPlayingId(null);
      return;
    }
    setPlayingId(item.id);
    void audioEngine.playTrack(item.previewUrl, {
      onEnded: () => setPlayingId(null),
      onError: () => setPlayingId(null),
    });
  };

  const handleRequestPreview = async (item: SearchTrackResult | TrackItem) => {
    if (!item.previewUrl) audioEngine.unlock();
    const matched = await resolvePreviewTracks([item]);
    const hit = matched.find((result) => result.id === item.id);
    if (!hit) return;

    setPlayingId(hit.id);
    void audioEngine.playTrack(hit.previewUrl, {
      onEnded: () => setPlayingId((current) => (current === hit.id ? null : current)),
      onError: () => setPlayingId((current) => (current === hit.id ? null : current)),
      onBlocked: () => setPlayingId((current) => (current === hit.id ? null : current)),
    });
  };

  const handleRemove = (id: string) => {
    setSelectedTracks((prev) =>
      prev
        .filter((t) => t.id !== id)
        .map((t, idx) => ({ ...t, rank: idx + 1 })),
    );
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setSelectedTracks((prev) => {
      const oldIdx = prev.findIndex((t) => t.id === active.id);
      const newIdx = prev.findIndex((t) => t.id === over.id);
      if (oldIdx < 0 || newIdx < 0) return prev;
      return arrayMove(prev, oldIdx, newIdx).map((t, idx) => ({ ...t, rank: idx + 1 }));
    });
  };

  const filteredImportedTracks = useMemo(() => {
    if (!importedPlaylist) return [];
    const kw = importFilter.trim().toLowerCase();
    if (!kw) return importedPlaylist.tracks;
    return importedPlaylist.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(kw) ||
        t.artist.toLowerCase().includes(kw) ||
        (t.album || '').toLowerCase().includes(kw),
    );
  }, [importedPlaylist, importFilter]);

  const handleGenerate = async () => {
    if (selectedTracks.length !== 10 || submitting) return;
    audioEngine.stop();
    setPlayingId(null);
    setSubmitting(true);
    setSubmitProgress(6);
    setSubmitError('');

    let trickleTimer: number | null = window.setInterval(() => {
      setSubmitProgress((prev) => (prev < 34 ? prev + 2 : prev));
    }, 180);

    try {
      // 1. Resolve missing 30s audio previews & covers (6% -> 38%)
      setSubmitStep('正在匹配高音质 30s 试听片段…');
      let enriched = selectedTracks.map((t, idx) => ({ ...t, rank: idx + 1 }));
      try {
        const res = await fetch('/api/audio/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tracks: enriched }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            results: Array<{ previewUrl?: string; coverUrl?: string }>;
          };
          enriched = enriched.map((t, idx) => ({
            ...t,
            previewUrl: t.previewUrl || data.results[idx]?.previewUrl,
            coverUrl: t.coverUrl || data.results[idx]?.coverUrl || '',
          }));
        }
      } catch {
        // Proceed gracefully even if audio resolution fails
      } finally {
        if (trickleTimer !== null) {
          window.clearInterval(trickleTimer);
          trickleTimer = null;
        }
      }
      setSubmitProgress(38);

      // 2. Extract 4-color fluid palettes from cover art (38% -> 68%)
      let palDone = 0;
      setSubmitStep('正在提取专辑封面流体色谱…');
      const withPalettes = await Promise.all(
        enriched.map(async (t, i) => {
          const palette = await extractPaletteFromCover(t.coverUrl, i);
          palDone += 1;
          setSubmitProgress(38 + Math.round((palDone / enriched.length) * 30));
          setSubmitStep(`正在提取专辑封面流体色谱 (${palDone}/10)`);
          return {
            ...t,
            palette,
            paletteVersion: CURRENT_PALETTE_VERSION,
          };
        }),
      );

      // 3. Save report to SQLite backend (68% -> 82%)
      setSubmitStep('正在生成专属年度档案…');
      setSubmitProgress(76);
      const payload = {
        year,
        curatorName: curatorName.trim() || '匿名乐迷',
        stageMode: 'story-cinema' as const,
        tracks: withPalettes,
      };

      const saveRes = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!saveRes.ok) {
        const errData = (await saveRes.json()) as { error?: string };
        throw new Error(errData.error || '生成放映厅失败');
      }

      const { report } = (await saveRes.json()) as { report: Top10Report };
      setSubmitProgress(82);

      // 4. Pre-warm opening tracks (#10, #09, #08) audio blobs & covers (82% -> 100%)
      setSubmitStep('正在预热首播音频与封面…');
      const openingTracks = [...report.tracks].sort((a, b) => b.rank - a.rank).slice(0, 3);
      for (const t of openingTracks) {
        if (t.coverUrl) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = getProxiedImageUrl(t.coverUrl);
        }
      }
      await audioEngine.prefetchBatch(
        openingTracks.map((t) => t.previewUrl),
        (done, total) => {
          setSubmitProgress(82 + Math.round((done / Math.max(1, total)) * 18));
        },
        3200,
      );

      setSubmitProgress(100);
      setSubmitStep('准备就绪，即将开启…');
      await new Promise((r) => setTimeout(r, 320));
      onReportCreated(report);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '生成失败，请重试');
      setSubmitting(false);
      setSubmitStep('');
      setSubmitProgress(0);
    } finally {
      if (trickleTimer !== null) {
        window.clearInterval(trickleTimer);
      }
    }
  };

  const renderCandidateRow = (item: SearchTrackResult) => {
    const key = `${item.title.toLowerCase()}::${item.artist.toLowerCase()}`;
    const alreadyAdded = selectedKeySet.has(key);
    const full = selectedTracks.length >= 10;
    const isPlaying = playingId === item.id;
    const previewActionState = previewActionStateFor(
      item,
      matchingPreviewIds,
      unavailablePreviewIds,
    );

    return (
      <div
        key={item.id}
        className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 transition hover:border-white/18 hover:bg-white/[0.055]"
      >
        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-white/10">
          {item.coverUrl ? (
            <img
              src={getProxiedImageUrl(item.coverUrl)}
              alt={item.title}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/30">
              <Disc3 className="h-5 w-5" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-white">{item.title}</p>
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-white/60">
              {PLATFORM_LABEL[item.sourcePlatform] || item.sourcePlatform}
            </span>
          </div>
          <p className="truncate text-xs text-white/55">
            {item.artist}
            {item.album ? ` · ${item.album}` : ''}
          </p>
        </div>

        <TrackPreviewButton
          hasPreview={Boolean(item.previewUrl)}
          isPlaying={isPlaying}
          actionState={previewActionState}
          onTogglePlay={() => handleToggleAudition(item)}
          onRequestPreview={() => {
            void handleRequestPreview(item);
          }}
        />

        <button
          onClick={() => addTrack(item)}
          disabled={alreadyAdded || full}
          className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium transition ${
            alreadyAdded
              ? 'bg-emerald-500/20 text-emerald-300'
              : full
                ? 'bg-white/8 text-white/30'
                : 'bg-[#f5f3ee] text-[#141413] hover:bg-white'
          }`}
        >
          {alreadyAdded ? (
            <>
              <Check className="h-3 w-3" /> 已选
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" /> 加入
            </>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-[#0a0a0c] text-[#f5f3ee]">
      {/* Subtle top ambient gradient */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-gradient-to-b from-indigo-950/30 via-fuchsia-950/12 to-transparent" />

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0a0a0c]/95 sm:bg-[#0a0a0c]/82 sm:backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackHome}
              className="flex items-center gap-1.5 rounded-full border border-white/12 px-3 py-1.5 text-xs text-white/75 transition hover:border-white/30 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回
            </button>
            <div>
              <h1 className="text-sm font-medium tracking-wide text-white sm:text-base">
                年度 Top 10 选歌工作台
              </h1>
              <p className="hidden text-[11px] text-white/45 sm:block">
                选满 10 首并拖拽排序
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono-num text-xs text-white/60">
              已选 <strong className="text-white">{selectedTracks.length}</strong> / 10
            </span>
          </div>
        </div>
      </header>

      {/* Main 2-Column Workspace */}
      <main className="relative z-10 mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:gap-8">
        {/* LEFT COLUMN: Track Sourcing */}
        <section className="flex flex-col gap-4 lg:col-span-7">
          {/* Source Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5">
            {[
              { id: 'import', label: '歌单链接导入', icon: Link2 },
              { id: 'search', label: '单曲搜索', icon: Search },
              { id: 'custom', label: '手动添加', icon: Upload },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = sourceTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setSourceTab(tab.id as 'import' | 'search' | 'custom')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-medium transition sm:text-sm ${
                    active
                      ? 'bg-[#f5f3ee] text-[#141413] shadow'
                      : 'text-white/65 hover:bg-white/6 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {previewNotice && (
            <p
              role="status"
              className="rounded-xl border border-amber-300/20 bg-amber-400/10 px-3.5 py-2 text-xs text-amber-100/90"
            >
              {previewNotice}
            </p>
          )}

          {/* TAB 1: Playlist Link Import */}
          {sourceTab === 'import' && (
            <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5">
              <div>
                <p className="text-sm font-medium text-white">
                  粘贴公开歌单链接或分享文案
                </p>
                <p className="mt-1 text-xs text-white/50">
                  支持网易云 / QQ 音乐 / Apple Music
                </p>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  value={playlistInput}
                  onChange={(e) => setPlaylistInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleImportPlaylist()}
                  placeholder="粘贴歌单链接，例如 https://music.163.com/playlist?id=..."
                  className="flex-1 rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                />
                <button
                  onClick={handleImportPlaylist}
                  disabled={importing || !playlistInput.trim()}
                  className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#f5f3ee] px-5 py-3 text-sm font-medium text-[#141413] transition hover:bg-white disabled:opacity-40"
                >
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  解析歌单
                </button>
              </div>

              {importError && (
                <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                  {importError}
                </div>
              )}

              {importedPlaylist && (
                <div className="flex flex-col gap-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5">
                    <div className="flex items-center gap-3">
                      {importedPlaylist.coverUrl && (
                        <img
                          src={getProxiedImageUrl(importedPlaylist.coverUrl)}
                          alt={importedPlaylist.playlistName}
                          className="h-10 w-10 rounded-md object-cover"
                        />
                      )}
                      <div>
                        <p className="text-sm font-medium text-white">{importedPlaylist.playlistName}</p>
                        <p className="text-[11px] text-white/50">
                          {PLATFORM_LABEL[importedPlaylist.platform]} · 共解析 {importedPlaylist.tracks.length} 首候选曲目
                        </p>
                        {importedPlaylist.trackCount > importedPlaylist.tracks.length && (
                          <p className="mt-1 text-[11px] text-amber-200/75">
                            歌单共 {importedPlaylist.trackCount} 首，当前载入 {importedPlaylist.tracks.length} 首
                          </p>
                        )}
                      </div>
                    </div>
                    <input
                      value={importFilter}
                      onChange={(e) => setImportFilter(e.target.value)}
                      placeholder="筛选歌名/歌手…"
                      className="w-40 rounded-lg border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
                    />
                  </div>
                  <div className="thin-scroll flex max-h-[52dvh] flex-col gap-2 overflow-y-auto pr-1">
                    {filteredImportedTracks.map(renderCandidateRow)}
                  </div>
                </div>
              )}

              {!importedPlaylist && !importError && (
                <div className="rounded-xl border border-dashed border-white/12 px-5 py-10 text-center text-xs text-white/40">
                  或切换「单曲搜索」直接搜歌试听
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Live Single-Track Search */}
          {sourceTab === 'search' && (
            <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索歌名、歌手或专辑（支持中文 / 英文 / 日韩）"
                  className="w-full rounded-xl border border-white/15 bg-black/40 py-3 pr-10 pl-11 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                  autoFocus
                />
                {searching && (
                  <Loader2 className="absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 animate-spin text-white/50" />
                )}
              </div>

              <div className="thin-scroll flex max-h-[58dvh] flex-col gap-2 overflow-y-auto pr-1">
                {searchResults.length > 0 ? (
                  searchResults.map(renderCandidateRow)
                ) : searchQuery.trim() && !searching ? (
                  <p className="py-12 text-center text-xs text-white/45">未找到相关曲目，可以换个关键词或使用「手动添加」</p>
                ) : (
                  <div className="flex flex-wrap justify-center gap-2 py-8">
                    {['方大同', '周杰伦', 'Frank Ocean', 'Billie Eilish', '宇多田光', '落日飞车'].map((kw) => (
                      <button
                        key={kw}
                        onClick={() => setSearchQuery(kw)}
                        className="rounded-full border border-white/12 bg-white/5 px-3.5 py-1.5 text-xs text-white/70 transition hover:border-white/30 hover:text-white"
                      >
                        {kw}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Manual Custom Fallback */}
          {sourceTab === 'custom' && (
            <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5">
              <p className="text-sm font-medium text-white">手动录入冷门曲目或本地音频</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="歌曲名称 *"
                  className="rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                />
                <input
                  value={customArtist}
                  onChange={(e) => setCustomArtist(e.target.value)}
                  placeholder="歌手 *"
                  className="rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                />
                <input
                  value={customAlbum}
                  onChange={(e) => setCustomAlbum(e.target.value)}
                  placeholder="专辑名（选填）"
                  className="rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none sm:col-span-2"
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <input
                    value={customCoverUrl.startsWith('data:') ? '已选择本地封面图片' : customCoverUrl}
                    onChange={(e) => setCustomCoverUrl(e.target.value)}
                    placeholder="封面图片 URL（或点击右侧上传）"
                    className="flex-1 rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                  />
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleCoverUpload(e.target.files?.[0])}
                  />
                  <button
                    onClick={() => coverInputRef.current?.click()}
                    className="rounded-xl border border-white/15 bg-white/6 px-4 py-2.5 text-xs text-white/85 transition hover:border-white/35"
                  >
                    上传封面
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    value={customAudioUrl.startsWith('blob:') ? '已加载本地音频文件' : customAudioUrl}
                    onChange={(e) => setCustomAudioUrl(e.target.value)}
                    placeholder="音频试听 URL（选填，不填也可放映）"
                    className="flex-1 rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                  />
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => handleAudioUpload(e.target.files?.[0])}
                  />
                  <button
                    onClick={() => audioInputRef.current?.click()}
                    className="rounded-xl border border-white/15 bg-white/6 px-4 py-2.5 text-xs text-white/85 transition hover:border-white/35"
                  >
                    上传音频
                  </button>
                </div>
              </div>

              <button
                onClick={handleAddCustom}
                disabled={!customTitle.trim() || !customArtist.trim() || selectedTracks.length >= 10}
                className="flex items-center justify-center gap-2 rounded-xl bg-[#f5f3ee] py-3 text-sm font-medium text-[#141413] transition hover:bg-white disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
                加入 Top 10 排位台
              </button>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Minimalist Top 1-10 Ranking Stage */}
        <aside className="flex flex-col gap-4 lg:col-span-5">
          <div className="sticky top-20 flex flex-col gap-4 rounded-2xl border border-white/12 bg-[#121216] p-4 sm:bg-white/[0.03] sm:p-5 sm:backdrop-blur-xl">
            {/* Curator Name + Year (Strictly NO comment/review fields) */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="mb-1.5 block text-[11px] tracking-wider text-white/50 uppercase">
                  你的署名
                </label>
                <input
                  value={curatorName}
                  onChange={(e) => setCuratorName(e.target.value)}
                  maxLength={32}
                  placeholder="例如：Lina / 深夜听歌人"
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] tracking-wider text-white/50 uppercase">
                  年度
                </label>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="font-mono-num w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm text-white focus:border-white/40 focus:outline-none"
                >
                  {[2026, 2025, 2024, 2023].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Draggable 1..10 list */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-white/55">拖拽排序 · 01 为榜首</span>
              <span className="font-mono-num text-xs text-white/75">
                {selectedTracks.length} / 10
              </span>
            </div>

            <div className="thin-scroll flex flex-col gap-2 lg:max-h-[48dvh] lg:overflow-y-auto lg:pr-1">
              {selectedTracks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 py-12 text-center text-xs text-white/40">
                  从左侧导入歌单或搜索歌曲
                  <br />
                  挑出你的 10 首年度心头好
                </div>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={selectedTracks.map((t) => t.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {selectedTracks.map((track, idx) => (
                      <SortableRankRow
                        key={track.id}
                        track={track}
                        index={idx}
                        playingId={playingId}
                        previewActionState={previewActionStateFor(
                          track,
                          matchingPreviewIds,
                          unavailablePreviewIds,
                        )}
                        onToggleAudition={handleToggleAudition}
                        onRequestPreview={(item) => {
                          void handleRequestPreview(item);
                        }}
                        onRemove={handleRemove}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              )}
            </div>

            {submitError && (
              <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {submitError}
              </div>
            )}

            <ShimmerButton
              onClick={handleGenerate}
              disabled={selectedTracks.length !== 10 || submitting}
              className="w-full gap-2 py-3.5 text-sm font-semibold text-[#f5f3ee] shadow-lg"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{submitStep || '正在生成…'}</span>
                </>
              ) : selectedTracks.length < 10 ? (
                <span>还需再选 {10 - selectedTracks.length} 首歌曲</span>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>生成我的年度 Top 10</span>
                </>
              )}
            </ShimmerButton>
          </div>
        </aside>
      </main>

      {/* Full-Screen Generation & Audio Pre-Warm Preloader */}
      {submitting && (
        <div
          data-studio-preloader="true"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#08080c]/92 px-6 text-center backdrop-blur-xl"
        >
          <AnimatedCircularProgressBar
            value={submitProgress}
            gaugePrimaryColor="#f5f3ee"
            gaugeSecondaryColor="rgba(255, 255, 255, 0.14)"
            strokeWidth={7}
            className="size-36 text-3xl font-medium"
          />
          <p className="mt-6 text-sm font-medium tracking-[0.12em] text-[#f5f3ee]">
            {submitStep || '正在准备…'}
          </p>
          <p className="mt-2 text-xs tracking-[0.1em] text-white/45">
            预加载完成后切歌与播放更流畅
          </p>
        </div>
      )}
    </div>
  );
}
