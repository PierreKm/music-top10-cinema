import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Disc3, GripVertical, Trash2 } from 'lucide-react';
import type { TrackItem } from '../../types/music';
import { getProxiedImageUrl } from '../../utils/mediaUrl';
import { TrackPreviewButton, type PreviewActionState } from './TrackPreviewButton';

interface SortableRankRowProps {
  track: TrackItem;
  index: number;
  playingId: string | null;
  previewActionState: PreviewActionState;
  onToggleAudition: (t: TrackItem) => void;
  onRequestPreview: (t: TrackItem) => void;
  onRemove: (id: string) => void;
}

export function SortableRankRow({
  track,
  index,
  playingId,
  previewActionState,
  onToggleAudition,
  onRequestPreview,
  onRemove,
}: SortableRankRowProps) {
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
