import { motion, useTransform, type MotionValue } from 'framer-motion';
import type { PaletteColors, TrackItem } from '../../types/music';
import { getProxiedImageUrl } from '../../utils/mediaUrl';

interface DraggableAlbumCoverProps {
  track: TrackItem;
  palette: PaletteColors;
  isNo1: boolean;
  dragX: MotionValue<number>;
  smoothTiltX: MotionValue<number>;
  smoothTiltY: MotionValue<number>;
}

/**
 * Pure square album cover for single-track screening scenes (NO.10 -> NO.01).
 * Driven by the stage-wide horizontal dragX motion value so swiping anywhere
 * on screen glides the cover and metadata cohesively along a 3D perspective arc.
 */
export function DraggableAlbumCover({
  track,
  palette,
  isNo1,
  dragX,
  smoothTiltX,
  smoothTiltY,
}: DraggableAlbumCoverProps) {
  const dragRotateY = useTransform(dragX, [-260, 0, 260], [-6, 0, 6]);
  const dragScale = useTransform(dragX, [-260, 0, 260], [0.96, 1, 0.96]);
  const combinedRotateY = useTransform([smoothTiltY, dragRotateY], ([ty, dr]: number[]) => ty + dr);

  const sheenX = useTransform(smoothTiltY, (ty) => ty * 5.5);
  const sheenY = useTransform(smoothTiltX, (tx) => -tx * 5.5);

  const proxiedCover = track.coverUrl ? getProxiedImageUrl(track.coverUrl) : '';

  return (
    <motion.div
      data-single-cover="true"
      style={{
        x: dragX,
        rotateX: smoothTiltX,
        rotateY: combinedRotateY,
        scale: dragScale,
        perspective: '1200px',
      }}
      className="relative shrink-0 select-none overflow-visible"
    >
      {/* Ambient #01 spotlight halo */}
      {isNo1 && (
        <div
          className="pointer-events-none absolute -inset-6 -z-20 rounded-[32px] opacity-65 blur-2xl"
          style={{
            background: `radial-gradient(circle, ${palette[3]}58 0%, ${palette[1]}35 48%, transparent 76%)`,
          }}
        />
      )}

      <div
        style={{
          boxShadow: `0 30px 90px -15px rgba(0,0,0,0.72), 0 0 70px -22px ${palette[1]}78`,
        }}
        className={`relative aspect-square w-[min(60vw,31dvh,248px)] overflow-hidden rounded-2xl border sm:w-[330px] lg:w-[360px] ${
          isNo1 ? 'border-white/40 ring-1 ring-white/25' : 'border-white/18'
        }`}
      >
        {proxiedCover ? (
          <img
            src={proxiedCover}
            alt={track.title}
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center"
            style={{
              background: `linear-gradient(135deg, ${palette[1]}, ${palette[2]})`,
            }}
          >
            <span className="font-display text-8xl text-white/75">
              {String(track.rank).padStart(2, '0')}
            </span>
          </div>
        )}

        {/* Pure GPU compositor pointer-reactive soft sheen */}
        <motion.div
          className="pointer-events-none absolute -inset-[35%] opacity-45 will-change-transform"
          style={{
            x: sheenX,
            y: sheenY,
            background:
              'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.05) 34%, transparent 64%)',
          }}
        />
      </div>
    </motion.div>
  );
}
