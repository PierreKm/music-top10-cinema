import { Loader2, Music2, Pause, Play, VolumeX } from 'lucide-react';

export type PreviewActionState = 'idle' | 'matching' | 'not_found';

interface TrackPreviewButtonProps {
  hasPreview: boolean;
  isPlaying: boolean;
  actionState: PreviewActionState;
  compact?: boolean;
  onTogglePlay: () => void;
  onRequestPreview: () => void;
}

export function TrackPreviewButton({
  hasPreview,
  isPlaying,
  actionState,
  compact = false,
  onTogglePlay,
  onRequestPreview,
}: TrackPreviewButtonProps) {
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
