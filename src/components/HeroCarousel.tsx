import {useState} from 'react';
import {Bookmark, ChevronLeft, ChevronRight, Clapperboard, Play} from 'lucide-react';
import {MediaItem, formatDuration} from '../utils/mediaCatalog';
import {resolveAppUrl} from '../utils/assetUrl';

interface HeroCarouselProps {
  items: MediaItem[];
  savedIds: string[];
  onPlay: (item: MediaItem) => void;
  onToggleSave: (id: string) => void;
}

export function HeroCarousel({items, savedIds, onPlay, onToggleSave}: HeroCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  if (items.length === 0) {
    return (
      <section aria-label="Video nổi bật" className="vercel-gloss relative flex aspect-[6/9] max-h-[460px] flex-col items-center justify-center gap-3 border border-white/[0.15] bg-gradient-to-b from-white/[0.06] to-black p-6 text-center">
        <Clapperboard className="h-8 w-8 text-zinc-500" />
        <h2 className="font-display text-lg font-semibold text-white">Video nổi bật</h2>
        <p className="max-w-[240px] text-sm leading-5 text-zinc-400">Video đã được duyệt sẽ hiển thị tại khu vực này.</p>
      </section>
    );
  }

  // Retain real approved records even when their thumbnail is missing or fails.
  const availableItems = items.filter((item) => !item.thumbnail?.trim() || !failedImages[item.id]);

  const safeIndex = activeIndex % availableItems.length;
  const activeItem = availableItems[safeIndex];
  const isSaved = savedIds.includes(activeItem.id);

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + availableItems.length) % availableItems.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % availableItems.length);
  };

  return (
    <section
      aria-label="Tiêu điểm nổi bật"
      className="vercel-gloss relative overflow-hidden rounded-none border border-white/[0.15]"
    >
      <div className="relative aspect-[6/9] max-h-[460px] w-full overflow-hidden flex flex-col justify-end">
        {activeItem.thumbnail?.trim() && !failedImages[activeItem.id] ? (
          <img
            key={activeItem.id}
            src={resolveAppUrl(activeItem.thumbnail)}
            alt={activeItem.title}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            sizes="(max-width: 420px) 100vw, 420px"
            onError={() => setFailedImages((prev) => ({...prev, [activeItem.id]: true}))}
            className="animate-modal-backdrop-in absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-zinc-800 via-zinc-950 to-black">
            <Clapperboard className="h-12 w-12 text-zinc-600" />
          </div>
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/65 to-black/20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white/[0.08] to-transparent"
        />

        <div className="relative z-10 p-4 space-y-3">
          <div key={activeItem.id} className="space-y-2 animate-tab-enter">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tracking-wide text-zinc-300">
              <span className="text-white font-semibold uppercase">{activeItem.categoryLabel}</span>
              <span aria-hidden="true" className="text-zinc-600">
                /
              </span>
              <span>{activeItem.resolution}</span>
              <span aria-hidden="true" className="text-zinc-600">
                /
              </span>
              <span className="tabular-nums">{formatDuration(activeItem.durationSec)}</span>
            </div>

            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-white text-balance">
              {activeItem.title}
            </h1>

            <p className="line-clamp-2 text-sm leading-relaxed text-zinc-300">
              {activeItem.description}
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onPlay(activeItem)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-none bg-white px-4 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-zinc-200 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Phát ngay</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleSave(activeItem.id)}
                aria-pressed={isSaved}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-none border border-white/[0.2] bg-black/80 px-4 py-2.5 text-sm font-medium text-white backdrop-blur-md transition-colors hover:border-white/40 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white whitespace-nowrap shrink-0"
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-white text-white' : 'text-zinc-300'}`} />
                <span>{isSaved ? 'Đã lưu' : 'Lưu'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-white/[0.1] pt-3">
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Chọn tiêu điểm">
              {availableItems.map((item, idx) => {
                const active = idx === safeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={`Xem tiêu điểm: ${item.title}`}
                    onClick={() => setActiveIndex(idx)}
                    className="flex h-8 items-center rounded-none px-0.5 focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <span
                      className={`block h-[2px] rounded-none transition-all duration-200 ${
                        active ? 'w-7 bg-white' : 'w-2.5 bg-white/25 hover:bg-white/50'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Slide trước"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-none border border-white/[0.16] bg-black/75 text-zinc-200 backdrop-blur-md transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Slide tiếp theo"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-none border border-white/[0.16] bg-black/75 text-zinc-200 backdrop-blur-md transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
