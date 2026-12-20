import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, LayoutGrid, Loader2, Rows3 } from 'lucide-react';
import type { PaletteColors, TrackItem } from '../../types/music';
import { renderCdShelfCapture } from '../../utils/cdShelfCaptureRenderer';
import { getFallbackPalette, hexToRgb } from '../../utils/colorPalette';
import { getProxiedImageUrl } from '../../utils/mediaUrl';

interface FinaleCdCollectionProps {
  year: number;
  curatorName: string;
  tracks: TrackItem[];
  selectedRank: number | null;
  hoverRank: number | null;
  isPlaying: boolean;
  onHoverRank: (rank: number | null) => void;
  onToggleSelectRank: (rank: number) => void;
}

interface RackLayout {
  isMobile: boolean;
  rackH: number;
  capH: number;
  closedPitch: number;
  spineW: number;
  slotPad: number;
  openSlotW: number;
  compressedPitch: number;
  compressedSpineW: number;
  frontCaseW: number;
}

function computeRackLayout(viewportWidth: number, viewportHeight: number): RackLayout {
  if (viewportWidth >= 900) {
    const rackH = Math.max(300, Math.min(396, Math.round(viewportHeight * 0.48)));
    return {
      isMobile: false,
      rackH,
      capH: 22,
      closedPitch: 50,
      spineW: 44,
      slotPad: 3,
      openSlotW: 416,
      compressedPitch: 50,
      compressedSpineW: 44,
      frontCaseW: Math.min(404, Math.round((rackH - 12) * 1.065)),
    };
  }
  if (viewportWidth >= 640) {
    const rackH = Math.max(270, Math.min(356, Math.round(viewportHeight * 0.44)));
    return {
      isMobile: false,
      rackH,
      capH: 20,
      closedPitch: 38,
      spineW: 33,
      slotPad: 2.5,
      openSlotW: 276,
      compressedPitch: 36,
      compressedSpineW: 31,
      frontCaseW: Math.min(266, Math.round((rackH - 12) * 1.065)),
    };
  }

  // Mobile (< 640px): height-aware single-screen 10-spine fit with generous side margins
  const availW = Math.max(290, Math.min(viewportWidth - 36, 512));
  const rackH = Math.max(198, Math.min(286, Math.round(viewportHeight * 0.34)));
  const capH = rackH < 250 ? 14 : 18;
  const slotPad = viewportWidth >= 500 ? 2 : 1.5;
  const closedPitch = Math.floor(availW / 10);
  const spineW = Math.max(18, closedPitch - slotPad * 2);
  const openSlotW = Math.min(236, Math.round(availW * 0.52));
  const compressedPitch = Math.floor((availW - openSlotW) / 9);
  const compressedSpineW = Math.max(13, compressedPitch - slotPad * 2);

  return {
    isMobile: true,
    rackH,
    capH,
    closedPitch,
    spineW,
    slotPad,
    openSlotW,
    compressedPitch,
    compressedSpineW,
    frontCaseW: Math.min(openSlotW - 6, Math.round(rackH * 1.02)),
  };
}

function getLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function blendHex(a: string, b: string, ratio: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r1 + (r2 - r1) * ratio)}${c(g1 + (g2 - g1) * ratio)}${c(b1 + (b2 - b1) * ratio)}`;
}

interface AcrylicCdCaseCardProps {
  track: TrackItem;
  palette: PaletteColors;
  compact?: boolean;
  highlighted?: boolean;
  className?: string;
}

/**
 * Closed transparent acrylic CD jewel case with left ribbed hinge spine,
 * right booklet tabs, crystal edge bevels, and pure-alpha diagonal sheen.
 * Zero backdrop-filter / mix-blend-mode for 60fps compositing over WebGL.
 */
function AcrylicCdCaseCard({
  track,
  palette,
  compact = false,
  highlighted = false,
  className = '',
}: AcrylicCdCaseCardProps) {
  const proxiedCover = track.coverUrl ? getProxiedImageUrl(track.coverUrl) : '';

  return (
    <div
      className={`relative flex aspect-[1.065/1] w-full overflow-hidden rounded-[5px] border ${
        highlighted
          ? 'border-white/55 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.82),0_0_36px_-14px_var(--cd-glow),inset_0_1px_0_rgba(255,255,255,0.6)]'
          : 'border-white/28 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.45)]'
      } ${className}`}
      style={{
        ['--cd-glow' as string]: `${palette[3]}99`,
        background:
          'linear-gradient(135deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.03) 40%, rgba(255,255,255,0.09) 100%)',
      }}
    >
      {/* Left Clear Ribbed Hinge Spine */}
      <div
        data-cd-spine="true"
        className={`relative flex h-full shrink-0 flex-col items-center justify-between border-r border-white/28 ${
          compact ? 'w-[14px] sm:w-[16px]' : 'w-[18px] sm:w-[22px]'
        }`}
        style={{
          background:
            'repeating-linear-gradient(90deg, rgba(255,255,255,0.28) 0px, rgba(255,255,255,0.28) 1px, rgba(16,18,24,0.62) 1px, rgba(16,18,24,0.62) 2.5px)',
        }}
      >
        <div className="mt-1.5 h-2 w-[68%] rounded-[1px] border border-white/35 bg-white/18" />
        <span
          className="pointer-events-none font-mono-num text-[6px] font-medium tracking-[0.18em] text-white/55 uppercase"
          style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
        >
          {compact ? 'CD' : 'COMPACT DISC'}
        </span>
        <div className="mb-1.5 h-2 w-[68%] rounded-[1px] border border-white/35 bg-white/18" />
        <div className="pointer-events-none absolute inset-y-0 left-0 w-[1px] bg-white/45" />
      </div>

      {/* Right Square Cover Booklet Compartment */}
      <div className="relative h-full flex-1 overflow-hidden bg-black/45">
        {proxiedCover ? (
          <img
            src={proxiedCover}
            alt={track.title}
            draggable={false}
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center"
            style={{
              background: `linear-gradient(135deg, ${palette[1]}, ${palette[2]})`,
            }}
          >
            <span className="font-display text-3xl text-white/80">
              {String(track.rank).padStart(2, '0')}
            </span>
          </div>
        )}

        {/* Inner booklet paper-edge thickness shadow */}
        <div className="pointer-events-none absolute inset-0 shadow-[inset_2px_0_8px_rgba(0,0,0,0.42),inset_-1px_0_4px_rgba(255,255,255,0.16),inset_0_1px_5px_rgba(255,255,255,0.22)]" />

        {/* Two tiny acrylic booklet retainer tabs on right edge */}
        <div className="pointer-events-none absolute top-[18%] right-0 h-3.5 w-[3px] rounded-l-[1px] border border-r-0 border-white/40 bg-white/25" />
        <div className="pointer-events-none absolute right-0 bottom-[18%] h-3.5 w-[3px] rounded-l-[1px] border border-r-0 border-white/40 bg-white/25" />

        {/* Pure-alpha diagonal acrylic glass sheen */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(126deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.03) 26%, transparent 48%, rgba(255,255,255,0.07) 76%, rgba(255,255,255,0.16) 100%)',
          }}
        />
      </div>

      {/* Outer crystalline acrylic frame bevel */}
      <div className="pointer-events-none absolute inset-0 rounded-[5px] ring-1 ring-inset ring-white/22" />
    </div>
  );
}

interface TaylorCdSpineProps {
  track: TrackItem;
  palette: PaletteColors;
  capH: number;
  isCompressed: boolean;
  isLocked: boolean;
}

/**
 * Photorealistic taylor.fyi/top-style CD jewel-case spine with molded clear end-caps,
 * 4 rotating record-label paper insert styles, auto contrast ink, and acrylic glare.
 */
function TaylorCdSpine({ track, palette, capH, isCompressed, isLocked }: TaylorCdSpineProps) {
  const proxiedCover = track.coverUrl ? getProxiedImageUrl(track.coverUrl) : '';
  const variant = (track.rank - 1) % 4;
  const vividBg = useMemo(() => blendHex(palette[2], palette[3], 0.45), [palette]);

  let isLightBg = false;
  if (variant === 2) {
    isLightBg = true;
  } else if (variant === 0) {
    isLightBg = getLuminance(palette[1]) > 148;
  } else if (variant === 3) {
    isLightBg = getLuminance(vividBg) > 148;
  } else {
    isLightBg = false;
  }

  const inkPrimary = isLightBg ? '#15161b' : '#f7f5f0';
  const inkMuted = isLightBg ? 'rgba(21,22,27,0.68)' : 'rgba(247,245,240,0.78)';
  const ruleColor = isLightBg ? 'rgba(21,22,27,0.22)' : 'rgba(255,255,255,0.28)';

  const textSizeClass = isCompressed
    ? 'text-[8.5px]'
    : 'text-[10.5px] sm:text-[12.5px] lg:text-[13.5px]';

  const artistSizeClass = isCompressed
    ? 'text-[7.5px]'
    : 'text-[9.5px] sm:text-[11px] lg:text-[11.5px]';

  return (
    <div
      className={`relative h-full w-full overflow-hidden rounded-[6px] border shadow-[0_16px_34px_rgba(0,0,0,0.68),inset_1.5px_0_0_rgba(255,255,255,0.42),inset_-1.5px_0_0_rgba(255,255,255,0.25)] ${
        isLocked ? 'border-white/65' : 'border-white/32'
      }`}
      style={{ backgroundColor: 'rgba(18, 20, 26, 0.84)' }}
    >
      {/* Top Molded Clear Polystyrene End-Cap */}
      <div
        className="pointer-events-none absolute top-0 right-0 left-0 z-20 flex flex-col justify-between px-[3px] py-[3px]"
        style={{
          height: capH,
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.46) 0%, rgba(210,216,228,0.20) 48%, rgba(15,17,22,0.62) 100%)',
          borderBottom: '1px solid rgba(255,255,255,0.34)',
        }}
      >
        <div className="mx-auto h-[55%] w-[82%] rounded-[2px] border-y border-white/32 bg-white/10" />
        <div className="pointer-events-none absolute top-[45%] left-0 h-[4px] w-[3px] rounded-r-[1px] bg-white/55" />
        <div className="pointer-events-none absolute top-[45%] right-0 h-[4px] w-[3px] rounded-l-[1px] bg-white/45" />
      </div>

      {/* Bespoke Album Spine Paper Insert */}
      <div
        className="absolute right-[2px] left-[2px] z-10 flex flex-col items-center justify-between overflow-hidden"
        style={{
          top: capH,
          bottom: capH,
          background:
            variant === 0
              ? `linear-gradient(180deg, ${palette[1]} 0%, ${palette[0]} 100%)`
              : variant === 2
                ? 'linear-gradient(180deg, #efede6 0%, #dedbd0 100%)'
                : variant === 3
                  ? `linear-gradient(180deg, ${vividBg} 0%, ${palette[1]} 100%)`
                  : palette[0],
        }}
      >
        {variant === 0 && proxiedCover && (
          <div className="relative h-[15%] w-full shrink-0 overflow-hidden border-b border-black/20">
            <img
              src={proxiedCover}
              alt=""
              draggable={false}
              decoding="async"
              className="h-full w-full object-cover"
            />
          </div>
        )}

        {variant === 1 && (
          <>
            {proxiedCover && (
              <img
                src={proxiedCover}
                alt=""
                draggable={false}
                decoding="async"
                className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover"
              />
            )}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `linear-gradient(180deg, ${palette[0]}78 0%, ${palette[0]}c4 52%, ${palette[0]}ec 100%)`,
              }}
            />
          </>
        )}

        {variant === 2 && (
          <div className="relative mt-2.5 flex w-full shrink-0 items-center justify-center">
            <div
              className="h-3 w-[68%] rounded-[1px] shadow-sm"
              style={{ backgroundColor: palette[1] }}
            />
          </div>
        )}

        {variant === 3 && (
          <div
            className="pointer-events-none h-2 w-full shrink-0 opacity-75"
            style={{ backgroundColor: palette[3] }}
          />
        )}

        {/* Vertical Record-Label Typography Block */}
        <div
          className="relative z-10 flex min-h-0 w-full flex-1 flex-col items-center justify-between py-3"
          style={{ color: inkPrimary }}
        >
          {!isCompressed && (
            <span
              className={`max-h-[42%] overflow-hidden text-ellipsis whitespace-nowrap font-medium tracking-[0.04em] ${artistSizeClass}`}
              style={{ writingMode: 'vertical-rl', textOrientation: 'mixed', color: inkMuted }}
            >
              {track.artist}
            </span>
          )}

          <span
            className={`max-h-[62%] overflow-hidden text-ellipsis whitespace-nowrap font-bold tracking-tight ${textSizeClass}`}
            style={{ writingMode: 'vertical-rl', textOrientation: 'mixed', color: inkPrimary }}
          >
            {track.title}
          </span>
        </div>

        {/* Bottom Catalog / Rank Stamp */}
        <div
          className="relative z-10 flex w-full shrink-0 flex-col items-center gap-1 pt-1.5 pb-2"
          style={{ borderTop: `1px solid ${ruleColor}`, color: inkPrimary }}
        >
          {!isCompressed && (
            <div className="flex w-[58%] flex-col gap-[2px] opacity-60">
              <div className="h-[1px] w-full" style={{ backgroundColor: inkPrimary }} />
              <div className="h-[1px] w-full" style={{ backgroundColor: inkPrimary }} />
            </div>
          )}
          <span
            className={`font-mono-num leading-none font-bold tracking-[0.08em] ${
              isCompressed ? 'text-[7.5px]' : 'text-[9.5px] sm:text-[10px]'
            }`}
          >
            {String(track.rank).padStart(2, '0')}
          </span>
          {!isCompressed && (
            <span className="font-mono-num text-[7px] leading-none tracking-[0.12em] uppercase opacity-60">
              2026
            </span>
          )}
        </div>
      </div>

      {/* Bottom Molded Clear Polystyrene End-Cap */}
      <div
        className="pointer-events-none absolute right-0 bottom-0 left-0 z-20 flex flex-col justify-between px-[3px] py-[3px]"
        style={{
          height: capH,
          background:
            'linear-gradient(0deg, rgba(255,255,255,0.44) 0%, rgba(210,216,228,0.18) 48%, rgba(15,17,22,0.62) 100%)',
          borderTop: '1px solid rgba(255,255,255,0.34)',
        }}
      >
        <div className="mx-auto my-auto h-[55%] w-[82%] rounded-[2px] border-y border-white/32 bg-white/10" />
        <div className="pointer-events-none absolute bottom-[45%] left-0 h-[4px] w-[3px] rounded-r-[1px] bg-white/55" />
        <div className="pointer-events-none absolute right-0 bottom-[45%] h-[4px] w-[3px] rounded-l-[1px] bg-white/45" />
      </div>

      {/* Full-height Clear Acrylic Vertical Glare Overlay */}
      <div
        className="pointer-events-none absolute inset-0 z-30"
        style={{
          background:
            'linear-gradient(90deg, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0.06) 18%, transparent 46%, rgba(0,0,0,0.14) 82%, rgba(255,255,255,0.22) 100%)',
        }}
      />
    </div>
  );
}

/**
 * Finale overview CD collection:
 * - Native CSS transitions + zero backdrop-filter/mix-blend passes for butter-smooth 60fps expand/hover.
 */
export function FinaleCdCollection({
  year,
  curatorName,
  tracks,
  selectedRank,
  hoverRank,
  onHoverRank,
  onToggleSelectRank,
}: FinaleCdCollectionProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [suppressHoverRank, setSuppressHoverRank] = useState<number | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [viewport, setViewport] = useState(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1280, h: 800 },
  );

  const rackRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const gridRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const shelfAreaRef = useRef<HTMLDivElement | null>(null);
  const shouldAnimateEnterRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const captureResetTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const morphLockUntilRef = useRef<number>(0);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
      if (captureResetTimerRef.current !== null) {
        window.clearTimeout(captureResetTimerRef.current);
      }
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const handleCaptureShelf = async () => {
    if (capturing) return;
    setCapturing(true);
    setShutterFlash(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setShutterFlash(false);
      flashTimerRef.current = null;
    }, 220);

    try {
      const sourceCanvas = document.querySelector('canvas[data-gl-inits]') as HTMLCanvasElement | null;
      const { dataUrl, blob } = await renderCdShelfCapture({
        year,
        curatorName,
        tracks,
        isExpanded,
        selectedRank,
        sourceCanvas,
      });

      const safeCurator = (curatorName || 'top10').trim().replace(/[^\w\u4e00-\u9fa5-]+/g, '-') || 'top10';
      const suffix = isExpanded ? 'grid' : selectedRank ? `rack-no${String(selectedRank).padStart(2, '0')}` : 'rack';
      const url = blob ? URL.createObjectURL(blob) : dataUrl;
      const a = document.createElement('a');
      a.href = url;
      a.download = `${year}-top10-${suffix}-${safeCurator}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (blob) {
        window.setTimeout(() => URL.revokeObjectURL(url), 2500);
      }

      setCaptured(true);
      if (captureResetTimerRef.current !== null) window.clearTimeout(captureResetTimerRef.current);
      captureResetTimerRef.current = window.setTimeout(() => {
        setCaptured(false);
        captureResetTimerRef.current = null;
      }, 1600);
    } catch {
      // swallow gracefully
    } finally {
      setCapturing(false);
    }
  };

  const layout = useMemo(() => computeRackLayout(viewport.w, viewport.h), [viewport.w, viewport.h]);

  const focusedRank = useMemo(() => {
    const activeHover = hoverRank !== null && hoverRank !== suppressHoverRank ? hoverRank : null;
    return activeHover ?? selectedRank;
  }, [hoverRank, suppressHoverRank, selectedRank]);

  const focusedTrack = useMemo(() => {
    if (focusedRank === null) return null;
    return tracks.find((t) => t.rank === focusedRank) || null;
  }, [focusedRank, tracks]);

  const handleToggleExpand = () => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    setSuppressHoverRank(null);
    onHoverRank(null);
    morphLockUntilRef.current = performance.now() + 520;

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      shouldAnimateEnterRef.current = false;
      setIsExiting(false);
      setIsExpanded((prev) => !prev);
      return;
    }

    setIsExiting(true);
    shouldAnimateEnterRef.current = true;
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setIsExpanded((prev) => !prev);
      setIsExiting(false);
    }, 150);
  };

  useLayoutEffect(() => {
    if (!shouldAnimateEnterRef.current) return;
    shouldAnimateEnterRef.current = false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    if (isExpanded) {
      const cols = layout.isMobile ? 2 : 5;
      tracks.forEach((track, idx) => {
        const el = gridRefs.current.get(track.rank);
        if (!el) return;
        const row = Math.floor(idx / cols);
        const col = idx % cols;
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 16px, 0) scale(0.94)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          {
            duration: 340,
            delay: col * 26 + row * 48,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          },
        );
      });
    } else {
      tracks.forEach((track, idx) => {
        const el = rackRefs.current.get(track.rank);
        if (!el) return;
        const dx = (idx - 4.5) * 6;
        const delay = Math.round(Math.abs(idx - 4.5) * 22);
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            { opacity: 0, transform: `translate3d(${dx.toFixed(1)}px, 12px, 0) scale(0.95)` },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          {
            duration: 340,
            delay,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          },
        );
      });

      const shelf = shelfAreaRef.current;
      if (shelf) {
        shelf.getAnimations().forEach((a) => a.cancel());
        shelf.animate(
          [{ opacity: 0 }, { opacity: 1 }],
          { duration: 280, delay: 110, easing: 'ease-out', fill: 'backwards' },
        );
      }
    }
  }, [isExpanded, tracks, layout.isMobile]);

  const handleRackPointerEnter = (rank: number) => {
    if (performance.now() < morphLockUntilRef.current) return;
    if (suppressHoverRank !== null && suppressHoverRank !== rank) {
      setSuppressHoverRank(null);
    }
    onHoverRank(rank);
  };

  const handleRackPointerLeave = (rank: number) => {
    if (suppressHoverRank === rank) {
      setSuppressHoverRank(null);
    }
    if (hoverRank === rank) {
      onHoverRank(null);
    }
  };

  const handleRackClick = (rank: number) => {
    if (selectedRank === rank) {
      setSuppressHoverRank(rank);
      onToggleSelectRank(rank);
    } else {
      setSuppressHoverRank(null);
      onToggleSelectRank(rank);
    }
  };

  const anyOpen = focusedRank !== null;

  return (
    <div className="flex w-full flex-col items-center gap-3 sm:gap-3">
      {/* Expand / Collapse Collection Toggle + Independent Local Screenshot Button */}
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          data-finale-expand-toggle="true"
          onClick={handleToggleExpand}
          aria-pressed={isExpanded}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] px-4 text-xs font-medium tracking-[0.12em] text-white/88 transition hover:border-white/38 hover:bg-white/[0.14] hover:text-white"
        >
          {isExpanded ? (
            <>
              <Rows3 className="h-3.5 w-3.5 text-white/80" />
              收起
            </>
          ) : (
            <>
              <LayoutGrid className="h-3.5 w-3.5 text-white/80" />
              全部展开
            </>
          )}
        </button>

        <button
          type="button"
          data-finale-capture="true"
          onClick={handleCaptureShelf}
          disabled={capturing}
          aria-label="保存专辑陈列截图"
          title="截图保存当前专辑陈列"
          className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition active:scale-95 ${
            captured
              ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300'
              : 'border-white/18 bg-white/[0.08] text-white/80 hover:border-white/38 hover:bg-white/[0.14] hover:text-white'
          } disabled:cursor-wait disabled:opacity-60`}
        >
          {capturing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : captured ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Camera className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      <div
        style={{
          opacity: isExiting ? 0 : 1,
          transform: isExiting ? 'scale(0.965)' : 'scale(1)',
        }}
        className="relative flex w-full flex-col items-center transition-[opacity,transform] duration-150 ease-out"
      >
        {/* Subtle Shutter Flash on Screenshot */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-40 rounded-2xl bg-white/65 transition-opacity duration-200 ${
            shutterFlash ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {!isExpanded ? (
          <div
            data-cd-rack="true"
            className="flex w-full flex-col items-center"
          >
            {/* Large-Proportion Photorealistic Horizontal CD Spine Rack */}
            <div
              className="relative flex max-w-full items-center justify-center pt-2.5 pb-1.5 [perspective:1500px] sm:pt-4 sm:pb-2"
              style={{ minHeight: layout.rackH + 20 }}
              onPointerLeave={(e) => {
                if (e.pointerType !== 'touch') {
                  setSuppressHoverRank(null);
                  onHoverRank(null);
                }
              }}
            >
              {tracks.map((track) => {
                const palette = track.palette || getFallbackPalette(track.rank - 1);
                const isOpen = focusedRank === track.rank;
                const isLocked = selectedRank === track.rank;
                const isCompressed = layout.isMobile && anyOpen && !isOpen;
                const slotWidth = isOpen
                  ? layout.openSlotW
                  : isCompressed
                    ? layout.compressedPitch
                    : layout.closedPitch;
                const spineWidth = isCompressed ? layout.compressedSpineW : layout.spineW;

                return (
                  <button
                    key={track.id}
                    ref={(node) => {
                      if (node) rackRefs.current.set(track.rank, node);
                      else rackRefs.current.delete(track.rank);
                    }}
                    type="button"
                    data-rack-card={track.rank}
                    data-rack-open={isOpen ? 'true' : 'false'}
                    data-rack-locked={isLocked ? 'true' : 'false'}
                    aria-label={`NO.${String(track.rank).padStart(2, '0')} ${track.title} - ${track.artist}`}
                    aria-pressed={isLocked}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'touch') handleRackPointerEnter(track.rank);
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== 'touch') handleRackPointerLeave(track.rank);
                    }}
                    onClick={() => handleRackClick(track.rank)}
                    style={{
                      width: slotWidth,
                      height: layout.rackH,
                      paddingLeft: layout.slotPad,
                      paddingRight: layout.slotPad,
                      transform: isOpen ? 'translate3d(0, -8px, 0)' : 'translate3d(0, 0, 0)',
                      zIndex: isOpen ? 20 : 1,
                    }}
                    className="group relative flex shrink-0 cursor-pointer items-center justify-center transition-[width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width,transform] focus:outline-none [transform-style:preserve-3d]"
                  >
                    {/* Spine Layer */}
                    <div
                      style={{
                        width: spineWidth,
                        height: layout.rackH,
                        transformOrigin: 'left center',
                        opacity: isOpen ? 0 : 1,
                        transform: isOpen ? 'rotateY(-84deg)' : 'rotateY(0deg)',
                      }}
                      className="pointer-events-none absolute transition-[transform,opacity,width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
                    >
                      <TaylorCdSpine
                        track={track}
                        palette={palette}
                        capH={layout.capH}
                        isCompressed={isCompressed}
                        isLocked={isLocked}
                      />
                    </div>

                    {/* Front Acrylic Jewel Case Layer */}
                    <div
                      style={{
                        width: layout.frontCaseW,
                        transformOrigin: 'left center',
                        opacity: isOpen ? 1 : 0,
                        transform: isOpen
                          ? 'translateZ(20px) rotateY(0deg) scale(1)'
                          : 'translateZ(-8px) rotateY(82deg) scale(0.92)',
                      }}
                      className="pointer-events-none absolute flex shrink-0 items-center justify-center transition-[transform,opacity] duration-280 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
                    >
                      <AcrylicCdCaseCard
                        track={track}
                        palette={palette}
                        highlighted={isLocked || isOpen}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Subtle Obsidian Glass Shelf Line & Caption Bar */}
            <div ref={shelfAreaRef} className="flex w-full flex-col items-center">
              <div className="relative h-px w-[min(94vw,680px)] bg-gradient-to-r from-transparent via-white/24 to-transparent" />
              <div className="h-2.5 w-[min(86vw,600px)] rounded-full bg-white/[0.04] blur-md" />

              {/* Constant-Height Concise Track Caption Bar */}
              <div className="mt-1 flex min-h-[28px] flex-col items-center justify-center px-3 text-center">
                {focusedTrack ? (
                  <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: (focusedTrack.palette || getFallbackPalette(focusedTrack.rank - 1))[3],
                      }}
                    />
                    <span className="font-mono-num text-[11px] tracking-[0.16em] text-white/60">
                      {String(focusedTrack.rank).padStart(2, '0')}
                    </span>
                    <span className="text-xs font-semibold text-white sm:text-sm">
                      {focusedTrack.title}
                    </span>
                    <span className="text-xs text-white/55">— {focusedTrack.artist}</span>
                  </div>
                ) : (
                  <p className="text-[11px] tracking-[0.16em] text-white/45">
                    {layout.isMobile ? '点击预览 · 再点收回' : '划过预览 · 点击试听'}
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div
            data-cd-grid="true"
            className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-5 sm:gap-3"
          >
            {tracks.map((track) => {
              const selected = selectedRank === track.rank;
              const palette = track.palette || getFallbackPalette(track.rank - 1);

              return (
                <button
                  key={track.id}
                  ref={(node) => {
                    if (node) gridRefs.current.set(track.rank, node);
                    else gridRefs.current.delete(track.rank);
                  }}
                  type="button"
                  data-finale-card={track.rank}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') onHoverRank(track.rank);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType !== 'touch') {
                      onHoverRank(hoverRank === track.rank ? null : hoverRank);
                    }
                  }}
                  onClick={() => onToggleSelectRank(track.rank)}
                  aria-pressed={selected}
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border p-1.5 text-left transition duration-200 sm:p-2 ${
                    selected
                      ? 'scale-[1.02] border-white/55 bg-white/[0.13] shadow-2xl'
                      : 'border-white/14 bg-white/[0.06] hover:border-white/32 hover:bg-white/[0.10]'
                  }`}
                >
                  <div className="relative w-full transition-transform duration-200 group-hover:-translate-y-0.5">
                    <AcrylicCdCaseCard
                      track={track}
                      palette={palette}
                      compact={true}
                      highlighted={selected}
                    />
                    <span className="font-mono-num absolute top-1.5 left-4 rounded bg-black/72 px-1.5 py-0.5 text-[9px] font-medium text-white sm:left-5 sm:text-[10px]">
                      {String(track.rank).padStart(2, '0')}
                    </span>
                  </div>
                  <p className="mt-2 truncate text-xs font-medium text-white">{track.title}</p>
                  <p className="truncate text-[11px] text-white/55">{track.artist}</p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
