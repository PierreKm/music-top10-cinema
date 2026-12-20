import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { animate, motion, AnimatePresence, useMotionValue, useSpring, useTransform, type MotionValue } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Copy,
  Download,
  Home,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PaletteColors, Top10Report, TrackItem } from '../../types/music';
import { audioEngine } from '../../utils/audioEngine';
import {
  CURRENT_PALETTE_VERSION,
  extractPaletteFromCover,
  getFallbackPalette,
  hexToRgb,
} from '../../utils/colorPalette';
import { copyTextToClipboard } from '../../utils/clipboard';
import { getProxiedImageUrl } from '../../utils/mediaUrl';
import { buildShareUrl } from '../../utils/shareCodec';
import { DraggableAlbumCover } from './DraggableAlbumCover';
import { FinaleCdCollection } from './FinaleCdCollection';
import { FluidSoundCanvas, type BackgroundVisualMode } from './FluidSoundCanvas';
import { MicroSpectrumVisualizer } from './MicroSpectrumVisualizer';
import { AnimatedBgToggler } from '../ui/AnimatedBgToggler';
import { AnimatedCircularProgressBar } from '../ui/AnimatedCircularProgressBar';
import { ShimmerButton } from '../ui/ShimmerButton';

const PosterExportModal = lazy(() =>
  import('./PosterExportModal').then((m) => ({ default: m.PosterExportModal })),
);

interface StoryScreeningHallProps {
  initialReport: Top10Report;
  isDemo?: boolean;
  onNavigateHome: () => void;
  onNavigateCreate: () => void;
}

const TOTAL_SCENES = 12;
const OBSIDIAN_GALLERY_PALETTE: PaletteColors = ['#060609', '#12131a', '#171922', '#343846'];

const trackSlideVariants = {
  initial: (dir: number) => ({
    opacity: 0,
    x: dir * 160,
    scale: 0.95,
  }),
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const },
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: -dir * 160,
    scale: 0.95,
    transition: { duration: 0.22, ease: [0.4, 0, 1, 1] as const },
  }),
};

interface TrackStageSlideContentProps {
  track: TrackItem;
  palette: PaletteColors;
  isNo1: boolean;
  scene: number;
  hasDraggedCover: boolean;
  autoSkipping?: boolean;
  smoothTiltX: MotionValue<number>;
  smoothTiltY: MotionValue<number>;
  activeSlideDragXRef: MutableRefObject<MotionValue<number> | null>;
}

/**
 * Owns its own drag MotionValue so an exiting track keeps its exact finger-release
 * offset frozen while sliding off-screen, preventing any snap-back to center.
 */
function TrackStageSlideContent({
  track,
  palette,
  isNo1,
  scene,
  hasDraggedCover,
  autoSkipping = false,
  smoothTiltX,
  smoothTiltY,
  activeSlideDragXRef,
}: TrackStageSlideContentProps) {
  const localDragX = useMotionValue(0);
  const metaDragX = useTransform(localDragX, (v) => v * 0.45);

  useLayoutEffect(() => {
    activeSlideDragXRef.current = localDragX;
    return () => {
      if (activeSlideDragXRef.current === localDragX) {
        activeSlideDragXRef.current = null;
      }
    };
  }, [activeSlideDragXRef, localDragX]);

  return (
    <>
      {/* LEFT: Pure Square Album Cover driven by full-screen swipe + 3D tilt */}
      <DraggableAlbumCover
        track={track}
        palette={palette}
        isNo1={isNo1}
        dragX={localDragX}
        smoothTiltX={smoothTiltX}
        smoothTiltY={smoothTiltY}
      />

      {/* RIGHT: Minimalist Hero Metadata + Precision 24-Bar Micro Spectrum */}
      <motion.div
        style={{ x: metaDragX }}
        className="flex w-[min(88vw,400px)] flex-col items-center text-center [text-shadow:0_2px_20px_rgba(0,0,0,0.48)] md:items-start md:text-left lg:w-[440px]"
      >
        <div className="mb-2 flex items-center gap-2.5 sm:mb-3.5">
          <span
            className="h-2.5 w-2.5 rounded-full shadow-[0_0_12px_currentColor]"
            style={{ backgroundColor: palette[3], color: palette[3] }}
          />
          <span className="font-mono-num text-xs font-medium tracking-[0.3em] text-white/90 uppercase">
            {isNo1
              ? 'NO.01 · 年度之歌'
              : `NO.${String(track.rank).padStart(2, '0')}`}
          </span>
        </div>

        <h2 className="line-clamp-2 text-2xl leading-[1.16] font-semibold tracking-tight text-white sm:text-5xl">
          {track.title}
        </h2>
        <p className="mt-1.5 text-base font-normal tracking-wide text-white/90 sm:mt-3 sm:text-2xl">
          {track.artist}
        </p>
        {track.album && (
          <p className="mt-1 max-w-full truncate font-mono-num text-[11px] tracking-[0.18em] text-white/75 uppercase sm:mt-2 sm:text-xs">
            {track.album}
          </p>
        )}

        <div className="mt-3 flex items-center sm:mt-5">
          <MicroSpectrumVisualizer accentColor={palette[3]} />
        </div>

        {(!track.previewUrl || autoSkipping) && (
          <span
            data-auto-skip-badge="true"
            className="mt-3 rounded-full border border-white/15 bg-black/25 px-3 py-1 text-[11px] tracking-wider text-white/65 sm:mt-4"
          >
            暂无试听 · 自动切歌
          </span>
        )}

        {scene === 1 && !hasDraggedCover && (
          <p className="mt-3 text-[11px] tracking-[0.18em] text-white/55 sm:mt-5">
            左滑切歌 · 划动背景
          </p>
        )}
      </motion.div>
    </>
  );
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function blendPalettes(base: PaletteColors, accent: PaletteColors, ratio: number): PaletteColors {
  return base.map((hexA, i) => {
    const [r1, g1, b1] = hexToRgb(hexA);
    const [r2, g2, b2] = hexToRgb(accent[i]);
    return rgbToHex(r1 + (r2 - r1) * ratio, g1 + (g2 - g1) * ratio, b1 + (b2 - b1) * ratio);
  }) as PaletteColors;
}

export function StoryScreeningHall({
  initialReport,
  isDemo = false,
  onNavigateHome,
  onNavigateCreate,
}: StoryScreeningHallProps) {
  const [report, setReport] = useState<Top10Report>(initialReport);
  const [scene, setScene] = useState(0);
  const [navDir, setNavDir] = useState<1 | -1>(1);
  const navDirRef = useRef<1 | -1>(1);
  navDirRef.current = navDir;
  const [isPlaying, setIsPlaying] = useState(false);
  const [autoSkipping, setAutoSkipping] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [bgMode, setBgMode] = useState<BackgroundVisualMode>('fluid');
  const [hasDraggedCover, setHasDraggedCover] = useState(false);
  const [copied, setCopied] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterMounted, setPosterMounted] = useState(false);
  const [climaxMask, setClimaxMask] = useState(false);

  // Finale obsidian gallery state: null = pure obsidian default; set when hovering or clicking a card
  const [finaleSelectedRank, setFinaleSelectedRank] = useState<number | null>(null);
  const [finaleHoverRank, setFinaleHoverRank] = useState<number | null>(null);

  const progressFillRefs = useRef<Array<HTMLDivElement | null>>([]);
  const wheelLockRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);
  const snapBgModeRef = useRef<((mode: BackgroundVisualMode) => void) | null>(null);
  const bgToggleBtnRef = useRef<HTMLButtonElement | null>(null);

  // Pure GPU motion values for 3D cover tilt & full-screen horizontal swipe -> ZERO React re-renders
  const tiltX = useMotionValue(0);
  const tiltY = useMotionValue(0);
  const smoothTiltX = useSpring(tiltX, { stiffness: 130, damping: 20, mass: 0.5 });
  const smoothTiltY = useSpring(tiltY, { stiffness: 130, damping: 20, mass: 0.5 });

  const activeSlideDragXRef = useRef<MotionValue<number> | null>(null);
  const swipeRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    lastX: number;
    lastTime: number;
    lastMoveTime: number;
    vx: number;
    axis: 'pending' | 'x' | 'y';
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastX: 0,
    lastTime: 0,
    lastMoveTime: 0,
    vx: 0,
    axis: 'pending',
  });
  const draggedOnceRef = useRef(false);

  const handleFirstCoverDrag = useCallback(() => {
    setHasDraggedCover(true);
  }, []);

  const handleSwitchBgMode = useCallback((next: BackgroundVisualMode, syncSnap: boolean) => {
    setBgMode(next);
    if (syncSnap) {
      snapBgModeRef.current?.(next);
    }
  }, []);

  useEffect(() => {
    setReport(initialReport);
  }, [initialReport]);

  const rankedTracks = useMemo(() => {
    return [...report.tracks].sort((a, b) => a.rank - b.rank).slice(0, 10);
  }, [report.tracks]);

  // Prologue audio/cover warm-up state (skips immediately when already cached by CreatorStudio)
  const openingAudioUrls = useMemo(() => {
    const opening = [...rankedTracks].sort((a, b) => b.rank - a.rank).slice(0, 2);
    return opening.map((t) => t.previewUrl).filter((u): u is string => Boolean(u));
  }, [rankedTracks]);

  const [preloadProgress, setPreloadProgress] = useState(0);
  const [preloadReady, setPreloadReady] = useState(() => {
    if (openingAudioUrls.length === 0) return true;
    return openingAudioUrls.every((u) => audioEngine.isCached(u));
  });

  useEffect(() => {
    if (scene !== 0) {
      setPreloadReady(true);
      return;
    }
    if (openingAudioUrls.length === 0 || openingAudioUrls.every((u) => audioEngine.isCached(u))) {
      setPreloadProgress(100);
      setPreloadReady(true);
      return;
    }

    let cancelled = false;
    setPreloadReady(false);
    setPreloadProgress(18);

    const trickle = window.setInterval(() => {
      if (!cancelled) {
        setPreloadProgress((prev) => (prev < 86 ? prev + 6 : prev));
      }
    }, 240);

    const hardCap = window.setTimeout(() => {
      if (!cancelled) {
        setPreloadProgress(100);
        setPreloadReady(true);
      }
    }, 2800);

    audioEngine
      .prefetchBatch(
        openingAudioUrls,
        (done, total) => {
          if (!cancelled) {
            setPreloadProgress(Math.max(24, Math.round((done / Math.max(1, total)) * 100)));
          }
        },
        2600,
      )
      .finally(() => {
        if (cancelled) return;
        window.clearInterval(trickle);
        window.clearTimeout(hardCap);
        setPreloadProgress(100);
        window.setTimeout(() => {
          if (!cancelled) setPreloadReady(true);
        }, 180);
      });

    return () => {
      cancelled = true;
      window.clearInterval(trickle);
      window.clearTimeout(hardCap);
    };
  }, [scene, openingAudioUrls.join('|')]);

  // Rolling background prefetch: silently warm the next 2 tracks during playback
  useEffect(() => {
    if (scene < 1 || scene > 9) return;
    const upcomingScenes = [scene + 1, scene + 2].filter((s) => s <= 10);
    for (const nextScene of upcomingScenes) {
      const nextRank = 11 - nextScene;
      const nextTrack = rankedTracks.find((t) => t.rank === nextRank);
      if (nextTrack?.previewUrl) {
        void audioEngine.prefetchTrack(nextTrack.previewUrl, 5000);
      }
    }
  }, [scene, rankedTracks]);

  // Reset swipe tracking on scene change & clear Finale focus when entering Finale
  useEffect(() => {
    swipeRef.current.active = false;
    if (scene === 11) {
      setFinaleSelectedRank(null);
      setFinaleHoverRank(null);
    }
  }, [scene]);

  // Preload all 10 cover images in parallel
  useEffect(() => {
    for (const t of rankedTracks) {
      if (t.coverUrl) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = getProxiedImageUrl(t.coverUrl);
      }
    }
  }, [rankedTracks.map((t) => t.coverUrl).join('|')]);

  // Re-extract authentic v3 palettes automatically for legacy saved reports
  useEffect(() => {
    let cancelled = false;
    const needsRefresh = rankedTracks.filter(
      (t) => t.coverUrl && (!t.palette || t.paletteVersion !== CURRENT_PALETTE_VERSION),
    );
    if (needsRefresh.length === 0) return;

    Promise.all(
      rankedTracks.map(async (t, i) => {
        if (t.palette && t.paletteVersion === CURRENT_PALETTE_VERSION) return t;
        const p = await extractPaletteFromCover(t.coverUrl, i);
        return { ...t, palette: p, paletteVersion: CURRENT_PALETTE_VERSION };
      }),
    ).then((updated) => {
      if (cancelled) return;
      setReport((prev) => ({ ...prev, tracks: updated }));
    });
    return () => {
      cancelled = true;
    };
  }, [rankedTracks.map((t) => `${t.coverUrl}:${t.paletteVersion ?? 0}`).join('|')]);

  // Audio/content active track
  const activeTrack: TrackItem | null = useMemo(() => {
    if (scene >= 1 && scene <= 10) {
      const rank = 11 - scene;
      return rankedTracks.find((t) => t.rank === rank) || rankedTracks[rank - 1] || null;
    }
    if (scene === 11) {
      const targetRank = finaleSelectedRank ?? 1;
      return rankedTracks.find((t) => t.rank === targetRank) || rankedTracks[0] || null;
    }
    return rankedTracks[0] || null;
  }, [scene, rankedTracks, finaleSelectedRank]);

  const activePalette: PaletteColors = useMemo(() => {
    if (activeTrack?.palette) return activeTrack.palette;
    return getFallbackPalette(activeTrack ? activeTrack.rank - 1 : 0);
  }, [activeTrack]);

  // Finale visual background: pure obsidian gallery default + 36% ambient tint on hover/click
  const finaleVisualRank = finaleHoverRank ?? finaleSelectedRank;
  const finaleVisualTrack = useMemo(() => {
    if (scene !== 11 || finaleVisualRank === null) return null;
    return rankedTracks.find((t) => t.rank === finaleVisualRank) || null;
  }, [scene, finaleVisualRank, rankedTracks]);

  const canvasPalette: PaletteColors = useMemo(() => {
    if (scene !== 11) return activePalette;
    if (!finaleVisualTrack) return OBSIDIAN_GALLERY_PALETTE;
    const tPal = finaleVisualTrack.palette || getFallbackPalette(finaleVisualTrack.rank - 1);
    return blendPalettes(OBSIDIAN_GALLERY_PALETTE, tPal, 0.36);
  }, [scene, activePalette, finaleVisualTrack]);

  const canvasCoverUrl = useMemo(() => {
    if (scene !== 11) return activeTrack?.coverUrl;
    return finaleVisualTrack?.coverUrl;
  }, [scene, activeTrack?.coverUrl, finaleVisualTrack?.coverUrl]);

  const canvasDim = useMemo(() => {
    if (scene !== 11) return 1.0;
    return finaleVisualTrack ? 0.52 : 0.78;
  }, [scene, finaleVisualTrack]);

  const shareUrl = useMemo(() => buildShareUrl(report, !isDemo), [report, isDemo]);

  const setSegmentProgress = useCallback((idx: number, ratio: number) => {
    const el = progressFillRefs.current[idx];
    if (el) {
      el.style.width = `${Math.max(0, Math.min(100, ratio * 100))}%`;
    }
  }, []);

  const clearFallbackTimer = () => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearFallbackTimer();
      audioEngine.stop();
    };
  }, []);

  const navigateToScene = useCallback((target: number) => {
    const clamped = Math.max(0, Math.min(TOTAL_SCENES - 1, target));
    setScene((prev) => {
      if (clamped === prev) return prev;
      setNavDir(clamped >= prev ? 1 : -1);
      return clamped;
    });
  }, []);

  const goNext = useCallback(() => {
    setNavDir(1);
    setScene((prev) => Math.min(TOTAL_SCENES - 1, prev + 1));
  }, []);

  const goPrev = useCallback(() => {
    setNavDir(-1);
    setScene((prev) => Math.max(0, prev - 1));
  }, []);

  const handleStartScreening = () => {
    audioEngine.unlock();
    navigateToScene(1);
  };

  useEffect(() => {
    for (let i = 0; i < TOTAL_SCENES; i++) {
      if (i < scene) setSegmentProgress(i, 1);
      else if (i > scene) setSegmentProgress(i, 0);
      else setSegmentProgress(i, scene === 0 || scene === 11 ? 1 : 0);
    }
  }, [scene, setSegmentProgress]);

  // Play track audio on scene transitions — auto-skip unplayable tracks after a brief cue
  useEffect(() => {
    clearFallbackTimer();
    setAutoSkipping(false);

    if (scene === 0) {
      audioEngine.stop();
      setIsPlaying(false);
      return;
    }

    const track = activeTrack;
    if (!track) return;

    if (scene === 10) {
      setClimaxMask(true);
      setTimeout(() => setClimaxMask(false), 780);
    }

    let cancelled = false;
    let skipScheduled = false;
    const isCountdown = scene >= 1 && scene <= 10;

    const scheduleAutoSkip = () => {
      if (cancelled || skipScheduled || !isCountdown) return;
      skipScheduled = true;
      setAutoSkipping(true);
      setIsPlaying(false);
      setSegmentProgress(scene, 1);
      clearFallbackTimer();
      fallbackTimerRef.current = window.setTimeout(() => {
        if (cancelled) return;
        fallbackTimerRef.current = null;
        if (navDirRef.current === -1 && scene > 1) {
          goPrev();
        } else {
          goNext();
        }
      }, 650);
    };

    if (track.previewUrl) {
      audioEngine.playTrack(track.previewUrl, {
        onTimeUpdate: (cur, dur) => {
          if (!cancelled && isCountdown) {
            setSegmentProgress(scene, cur / Math.max(1, dur));
          }
        },
        onPlayStateChange: (playing) => {
          if (!cancelled) setIsPlaying(playing);
        },
        onEnded: () => {
          if (!cancelled && isCountdown) {
            goNext();
          }
        },
        onBlocked: () => {
          // Autoplay policy blocked playback; track is valid so stay here until user taps Play
          if (!cancelled) setIsPlaying(false);
        },
        onError: () => {
          scheduleAutoSkip();
        },
      });
    } else if (isCountdown) {
      audioEngine.stop();
      scheduleAutoSkip();
    }

    return () => {
      cancelled = true;
      clearFallbackTimer();
    };
  }, [scene, activeTrack?.id, activeTrack?.previewUrl, setSegmentProgress, goNext, goPrev]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (posterOpen) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (scene === 0) handleStartScreening();
        else {
          void audioEngine.togglePlay().then(setIsPlaying);
        }
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        if (bgToggleBtnRef.current) {
          bgToggleBtnRef.current.click();
        } else {
          handleSwitchBgMode(bgMode === 'fluid' ? 'apple-blur' : 'fluid', false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scene, posterOpen, goNext, goPrev, bgMode, handleSwitchBgMode]);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (posterOpen || scene === 11) return;
      const now = Date.now();
      if (now - wheelLockRef.current < 850) return;
      if (Math.abs(e.deltaY) < 34) return;
      wheelLockRef.current = now;
      if (e.deltaY > 0) goNext();
      else goPrev();
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => window.removeEventListener('wheel', onWheel);
  }, [posterOpen, scene, goNext, goPrev]);

  const handleTogglePlay = async () => {
    const playing = await audioEngine.togglePlay();
    setIsPlaying(playing);
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    audioEngine.setMuted(next);
  };

  const handleCopyShareLink = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleToggleFinaleRank = useCallback(
    (rank: number) => {
      setFinaleSelectedRank((prev) => {
        if (prev === rank) return null;
        if (activeTrack?.rank === rank && !isPlaying) {
          void audioEngine.togglePlay().then(setIsPlaying);
        }
        return rank;
      });
    },
    [activeTrack?.rank, isPlaying],
  );

  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const stageStateRef = useRef({ scene, posterOpen });
  stageStateRef.current = { scene, posterOpen };

  const commitOrResetSwipe = useCallback(
    (dx: number, s: typeof swipeRef.current) => {
      const { scene: curScene } = stageStateRef.current;
      const now = performance.now();
      const effectiveVx = now - s.lastMoveTime < 110 ? s.vx : 0;
      const totalSec = Math.max(0.02, (now - s.startTime) * 0.001);
      const avgVx = dx / totalSec;
      const distThreshold = Math.min(48, Math.max(36, window.innerWidth * 0.12));

      if (
        (dx < -distThreshold ||
          (effectiveVx < -220 && dx < -14) ||
          (totalSec < 0.28 && avgVx < -190 && dx < -24)) &&
        curScene < TOTAL_SCENES - 1
      ) {
        goNext();
        return;
      }
      if (
        (dx > distThreshold ||
          (effectiveVx > 220 && dx > 14) ||
          (totalSec < 0.28 && avgVx > 190 && dx > 24)) &&
        curScene > 1
      ) {
        goPrev();
        return;
      }
      if (activeSlideDragXRef.current) {
        animate(activeSlideDragXRef.current, 0, { type: 'spring', stiffness: 420, damping: 36 });
      }
    },
    [goNext, goPrev],
  );

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scene < 1 || scene > 10 || posterOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, [data-no-ripple="true"]')) return;

    activeSlideDragXRef.current?.stop();
    const now = performance.now();
    swipeRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: now,
      lastX: e.clientX,
      lastTime: now,
      lastMoveTime: now,
      vx: 0,
      axis: 'pending',
    };
  };

  // Native passive window listeners eliminate React SyntheticEvent overhead on idle mouse moves
  // and coalesce desktop cover tilt to at most one rAF per display frame.
  useEffect(() => {
    let tiltRafId = 0;
    let pendingTiltX = 0;
    let pendingTiltY = 0;

    const flushTilt = () => {
      tiltRafId = 0;
      const { scene: curScene } = stageStateRef.current;
      if (curScene >= 1 && curScene <= 10) {
        const nx = pendingTiltX / Math.max(1, window.innerWidth) - 0.5;
        const ny = pendingTiltY / Math.max(1, window.innerHeight) - 0.5;
        tiltX.set(-ny * 9);
        tiltY.set(nx * 11);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const { scene: curScene, posterOpen: curPosterOpen } = stageStateRef.current;

      if (curScene >= 1 && curScene <= 10 && e.pointerType !== 'touch') {
        pendingTiltX = e.clientX;
        pendingTiltY = e.clientY;
        if (!tiltRafId) {
          tiltRafId = requestAnimationFrame(flushTilt);
        }
      }

      const s = swipeRef.current;
      if (!s.active || s.pointerId !== e.pointerId || curScene < 1 || curScene > 10 || curPosterOpen) {
        return;
      }

      const now = performance.now();
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      const stepDx = e.clientX - s.lastX;

      if (s.axis === 'pending' && Math.hypot(dx, dy) > 7) {
        s.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        if (s.axis === 'x') {
          try {
            stageRootRef.current?.setPointerCapture(e.pointerId);
          } catch {
            // ignore if capture is unavailable
          }
        }
      }

      if (s.axis === 'x') {
        const damped = dx > 0 && curScene <= 1 ? dx * 0.22 : dx;
        activeSlideDragXRef.current?.set(damped);
        const elapsed = now - s.lastTime;
        if (elapsed >= 4 && Math.abs(stepDx) > 0) {
          const dt = elapsed * 0.001;
          s.vx = (stepDx / dt) * 0.65 + s.vx * 0.35;
          s.lastTime = now;
          s.lastMoveTime = now;
        }
        if (!draggedOnceRef.current && Math.abs(dx) > 18) {
          draggedOnceRef.current = true;
          handleFirstCoverDrag();
        }
      }

      s.lastX = e.clientX;
    };

    const onPointerUp = (e: PointerEvent) => {
      const s = swipeRef.current;
      if (!s.active || s.pointerId !== e.pointerId) return;
      s.active = false;
      try {
        if (stageRootRef.current?.hasPointerCapture(e.pointerId)) {
          stageRootRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore if capture was already released
      }

      const { scene: curScene, posterOpen: curPosterOpen } = stageStateRef.current;
      if (s.axis === 'x' && curScene >= 1 && curScene <= 10 && !curPosterOpen) {
        commitOrResetSwipe(e.clientX - s.startX, s);
      }
    };

    const onPointerCancel = () => {
      const s = swipeRef.current;
      if (!s.active) return;
      s.active = false;
      const { scene: curScene, posterOpen: curPosterOpen } = stageStateRef.current;
      if (s.axis === 'x' && curScene >= 1 && curScene <= 10 && !curPosterOpen) {
        commitOrResetSwipe(s.lastX - s.startX, s);
      } else if (activeSlideDragXRef.current) {
        animate(activeSlideDragXRef.current, 0, { type: 'spring', stiffness: 420, damping: 36 });
      }
    };

    const onMouseLeave = () => {
      if (tiltRafId) {
        cancelAnimationFrame(tiltRafId);
        tiltRafId = 0;
      }
      tiltX.set(0);
      tiltY.set(0);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { passive: true });
    document.documentElement.addEventListener('mouseleave', onMouseLeave);

    return () => {
      if (tiltRafId) cancelAnimationFrame(tiltRafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [commitOrResetSwipe, handleFirstCoverDrag, tiltX, tiltY]);

  const isNo1 = scene === 10;
  const displayRank = scene >= 1 && scene <= 10 ? 11 - scene : 1;

  return (
    <div
      ref={stageRootRef}
      className="relative min-h-dvh w-full overflow-x-hidden select-none text-[#f5f3ee]"
      style={{ touchAction: scene >= 1 && scene <= 10 ? 'pan-y' : 'auto' }}
      onPointerDown={handleStagePointerDown}
    >
      {/* Persistent Single WebGL Canvas supporting Silk Fluid <-> Apple Music 4-Lobe Blurred Cover Mesh */}
      <FluidSoundCanvas
        palette={canvasPalette}
        coverUrl={canvasCoverUrl}
        bgMode={bgMode}
        dim={canvasDim}
        intensity={scene === 0 ? 0.88 : isNo1 ? 1.12 : 1.0}
        interactive={true}
        snapModeRef={snapBgModeRef}
      />

      {/* Brief suspense swell mask when unveiling #01 */}
      <AnimatePresence>
        {climaxMask && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.72 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
            className="pointer-events-none fixed inset-0 z-20 bg-[#050507]"
          />
        )}
      </AnimatePresence>

      {/* Top 12-segment Story Progress Rail */}
      <header
        data-no-ripple="true"
        className={`fixed top-0 right-0 left-0 z-30 flex flex-col gap-2.5 px-4 pt-3.5 sm:gap-3 sm:px-8 sm:pt-5 ${
          scene === 11
            ? 'bg-gradient-to-b from-[#07070b]/92 via-[#07070b]/60 to-transparent pb-4'
            : ''
        }`}
      >
        <div className="flex items-center gap-1.5">
          {Array.from({ length: TOTAL_SCENES }).map((_, idx) => (
            <button
              key={idx}
              onClick={() => navigateToScene(idx)}
              className="group relative h-[3px] flex-1 overflow-hidden rounded-full bg-white/18 transition hover:h-[5px]"
              aria-label={idx === 0 ? '序章' : idx === 11 ? '终章' : `No.${11 - idx}`}
            >
              <div
                ref={(el) => {
                  progressFillRefs.current[idx] = el;
                }}
                className="h-full rounded-full bg-[#f5f3ee] transition-[width] duration-150"
                style={{ width: idx < scene ? '100%' : idx === scene && (scene === 0 || scene === 11) ? '100%' : '0%' }}
              />
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-[10px] tracking-[0.14em] text-white/65 uppercase sm:text-[11px] sm:tracking-[0.2em]">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={onNavigateHome}
              className="flex items-center gap-1.5 rounded-full border border-white/12 bg-black/25 px-3 py-1 backdrop-blur-md transition hover:border-white/30 hover:text-white"
            >
              <Home className="h-3 w-3" />
              <span className="hidden sm:inline">首页</span>
            </button>
            <span className="font-mono-num max-w-[126px] truncate sm:max-w-none">
              {report.year} · {report.curatorName}
            </span>
          </div>
          <div className="flex items-center gap-1.5 font-mono-num sm:gap-2">
            {isDemo && (
              <span className="rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-[9px] sm:px-2.5 sm:text-[10px]">
                DEMO
              </span>
            )}
            <span>
              {scene === 0 ? 'PROLOGUE' : scene === 11 ? 'FINALE' : `NO.${String(displayRank).padStart(2, '0')} / 10`}
            </span>
          </div>
        </div>
      </header>

      {/* Overall Page Top-Left Rank Numeral */}
      {scene >= 1 && scene <= 10 && activeTrack && (
        <div
          aria-hidden="true"
          data-rank-numeral="true"
          className="pointer-events-none fixed top-[62px] left-4 z-10 select-none sm:top-[76px] sm:left-8 lg:left-10"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={activeTrack.rank}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className={`font-display block leading-[0.86] font-semibold tracking-tighter blur-[0.7px] [mask-image:linear-gradient(155deg,rgba(0,0,0,1)_58%,rgba(0,0,0,0.38)_100%)] ${
                isNo1
                  ? 'text-[2.9rem] text-white/[0.46] sm:text-[6rem] lg:text-[7.2rem]'
                  : 'text-[2.6rem] text-white/[0.38] sm:text-[5.6rem] lg:text-[6.8rem]'
              }`}
            >
              {String(activeTrack.rank).padStart(2, '0')}
            </motion.span>
          </AnimatePresence>
        </div>
      )}

      {/* Main Stage Content */}
      <main
        className={`relative z-10 flex min-h-dvh w-full items-center justify-center overflow-x-clip px-3 sm:px-8 ${
          scene === 11
            ? 'pt-[76px] pb-[92px] sm:pt-15 sm:pb-22'
            : 'pt-[108px] pb-[88px] sm:pt-24 sm:pb-28'
        }`}
      >
        <AnimatePresence mode="popLayout" custom={navDir} initial={false}>
          {/* SCENE 0: INTRO CURTAIN */}
          {scene === 0 && (
            <motion.div
              key="intro"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -24, scale: 0.98 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              className="flex max-w-2xl flex-col items-center text-center"
            >
              <h1 className="font-display text-7xl leading-[0.95] font-medium tracking-tight sm:text-9xl">
                {report.year}
              </h1>
              <p className="font-display mt-3 text-3xl font-normal tracking-wide text-white/90 sm:text-5xl">
                Top 10
              </p>
              <div className="my-7 h-px w-20 bg-white/30" />
              <p className="text-sm tracking-[0.22em] text-white/75 uppercase">
                {report.curatorName}
              </p>

              <div className="mt-9 flex min-h-[116px] flex-col items-center justify-center">
                {!preloadReady ? (
                  <div
                    data-prologue-preloader="true"
                    className="flex flex-col items-center gap-3"
                  >
                    <AnimatedCircularProgressBar
                      value={preloadProgress}
                      gaugePrimaryColor="#f5f3ee"
                      gaugeSecondaryColor="rgba(255, 255, 255, 0.14)"
                      strokeWidth={7}
                      className="size-24 text-xl font-medium"
                    />
                    <div className="flex items-center gap-2.5 text-[11px] tracking-[0.14em] text-white/55">
                      <span>缓冲首播音画…</span>
                      <button
                        type="button"
                        data-no-ripple="true"
                        onClick={handleStartScreening}
                        className="cursor-pointer underline decoration-white/30 underline-offset-4 transition hover:text-white"
                      >
                        跳过
                      </button>
                    </div>
                  </div>
                ) : (
                  <ShimmerButton
                    data-no-ripple="true"
                    onClick={handleStartScreening}
                    className="gap-3 px-8 py-3.5 text-sm font-semibold tracking-[0.18em] text-[#f5f3ee] uppercase shadow-[0_14px_45px_rgba(0,0,0,0.45)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    开启放映
                  </ShimmerButton>
                )}
              </div>
            </motion.div>
          )}

          {/* SCENES 1..10: PURE AUDIOVISUAL CENTERED STAGE */}
          {scene >= 1 && scene <= 10 && activeTrack && (
            <motion.div
              key={`track-${activeTrack.rank}`}
              custom={navDir}
              variants={trackSlideVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="mx-auto flex w-fit max-w-full flex-col items-center justify-center gap-4 sm:gap-7 md:flex-row md:items-center md:justify-center md:gap-12 lg:gap-16"
            >
              <TrackStageSlideContent
                track={activeTrack}
                palette={activePalette}
                isNo1={isNo1}
                scene={scene}
                hasDraggedCover={hasDraggedCover}
                autoSkipping={autoSkipping}
                smoothTiltX={smoothTiltX}
                smoothTiltY={smoothTiltY}
                activeSlideDragXRef={activeSlideDragXRef}
              />
            </motion.div>
          )}

          {/* SCENE 11: FINALE OBSIDIAN GALLERY OVERVIEW */}
          {scene === 11 && (
            <motion.div
              key="finale"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              data-no-ripple="true"
              className="my-auto flex w-full max-w-[960px] flex-col items-center gap-3.5 sm:gap-3.5"
            >
              <div className="text-center [text-shadow:0_2px_18px_rgba(0,0,0,0.45)]">
                <p className="font-mono-num hidden text-[11px] tracking-[0.32em] text-white/65 uppercase sm:block">
                  {report.year} · {report.curatorName}
                </p>
                <h2 className="font-display text-[1.85rem] leading-none font-medium tracking-tight sm:mt-0.5 sm:text-4xl">
                  Top 10
                </h2>
              </div>

              <FinaleCdCollection
                year={report.year}
                curatorName={report.curatorName}
                tracks={rankedTracks}
                selectedRank={finaleSelectedRank}
                hoverRank={finaleHoverRank}
                isPlaying={isPlaying}
                onHoverRank={setFinaleHoverRank}
                onToggleSelectRank={handleToggleFinaleRank}
              />

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5 sm:gap-2.5 sm:pt-1">
                <button
                  onClick={() => {
                    setPosterMounted(true);
                    setPosterOpen(true);
                  }}
                  className="flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/35 bg-white/16 px-3.5 text-xs font-medium whitespace-nowrap text-[#f5f3ee] shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition hover:scale-[1.02] hover:border-white/55 hover:bg-white/24 sm:h-[42px] sm:gap-2 sm:px-5 sm:text-sm"
                >
                  <Download className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  音乐小票
                </button>
                <button
                  onClick={handleCopyShareLink}
                  className="flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/22 bg-black/35 px-3.5 text-xs whitespace-nowrap text-white/90 transition hover:border-white/45 hover:bg-white/12 sm:h-[42px] sm:gap-2 sm:px-5 sm:text-sm"
                >
                  {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400 sm:h-4 sm:w-4" /> : <Copy className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />}
                  {copied ? '已复制' : '分享链接'}
                </button>
                <button
                  data-hover-expand="true"
                  aria-label="重看"
                  title="重看"
                  onClick={() => navigateToScene(1)}
                  className="group flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/16 bg-black/28 text-xs text-white/75 transition-all duration-250 hover:border-white/38 hover:bg-white/10 hover:text-white sm:h-[42px] sm:w-auto sm:min-w-[42px] sm:px-3 sm:hover:px-4 sm:focus-visible:px-4 sm:text-sm"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="hidden overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] sm:ml-0 sm:inline-block sm:max-w-0 sm:opacity-0 sm:group-hover:ml-1.5 sm:group-hover:max-w-[84px] sm:group-hover:opacity-100 sm:group-focus-visible:ml-1.5 sm:group-focus-visible:max-w-[84px] sm:group-focus-visible:opacity-100">
                    重看
                  </span>
                </button>
                <button
                  data-hover-expand="true"
                  aria-label="我也要做"
                  title="我也要做"
                  onClick={onNavigateCreate}
                  className="group flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/16 bg-white/8 text-xs text-white/88 transition-all duration-250 hover:border-white/38 hover:bg-white/16 sm:h-[42px] sm:w-auto sm:min-w-[42px] sm:px-3 sm:hover:px-4 sm:focus-visible:px-4 sm:text-sm"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="hidden overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] sm:ml-0 sm:inline-block sm:max-w-0 sm:opacity-0 sm:group-hover:ml-1.5 sm:group-hover:max-w-[84px] sm:group-hover:opacity-100 sm:group-focus-visible:ml-1.5 sm:group-focus-visible:max-w-[84px] sm:group-focus-visible:opacity-100">
                    我也要做
                  </span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Minimalist Control Capsule */}
      {scene > 0 && (
        <div
          data-no-ripple="true"
          className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-black/72 px-2.5 py-1.5 sm:bottom-7 sm:gap-1.5 sm:bg-black/42 sm:backdrop-blur-xl"
        >
          <button
            onClick={goPrev}
            disabled={scene === 0}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/12 hover:text-white disabled:opacity-30"
            aria-label="上一幕"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            onClick={handleTogglePlay}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
            aria-label={isPlaying ? '暂停' : '播放'}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
          </button>

          <button
            onClick={goNext}
            disabled={scene === TOTAL_SCENES - 1}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/12 hover:text-white disabled:opacity-30"
            aria-label="下一幕"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="mx-0.5 h-4 w-px shrink-0 bg-white/15 sm:mx-1" />

          <button
            onClick={handleToggleMute}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/75 transition hover:bg-white/12 hover:text-white"
            aria-label={isMuted ? '取消静音' : '静音'}
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {/* Background mode switch: Magic UI AnimatedThemeToggler circular View Transition */}
          <AnimatedBgToggler
            ref={bgToggleBtnRef}
            bgMode={bgMode}
            onSwitchMode={handleSwitchBgMode}
          />

          {scene !== 11 && (
            <button
              onClick={() => navigateToScene(11)}
              className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] tracking-[0.12em] text-white/75 uppercase transition hover:bg-white/12 hover:text-white sm:px-3"
            >
              总览
            </button>
          )}
        </div>
      )}

      {/* Poster Export Modal (lazy-loaded on first open, keeps exit animation) */}
      {posterMounted && (
        <Suspense fallback={null}>
          <PosterExportModal
            open={posterOpen}
            onClose={() => setPosterOpen(false)}
            report={report}
            shareUrl={shareUrl}
          />
        </Suspense>
      )}
    </div>
  );
}
