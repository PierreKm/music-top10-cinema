import { useLayoutEffect, type MutableRefObject } from 'react';
import { motion, useMotionValue, useTransform, type MotionValue } from 'framer-motion';
import type { PaletteColors, TrackItem } from '../../types/music';
import { DraggableAlbumCover } from './DraggableAlbumCover';
import { MicroSpectrumVisualizer } from './MicroSpectrumVisualizer';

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
export function TrackStageSlideContent({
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
