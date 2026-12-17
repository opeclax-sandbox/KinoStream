import {useState} from 'react';
import {Bookmark, ChevronLeft, ChevronRight, Play} from 'lucide-react';
import {MediaItem, formatDuration} from '../utils/mediaCatalog';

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
    return null;
  }

  const safeIndex = activeIndex % items.length;
  const activeItem = items[safeIndex];
  const isSaved = savedIds.includes(activeItem.id);
  const showImage = Boolean(activeItem.thumbnail) && !failedImages[activeItem.id];

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % items.length);
  };

  return (
    <section aria-label="Tiêu điểm nổi bật" className="relative overflow-hidden rounded-none border border-white/10 bg-[#1E1E22]">
      <div className="relative min-h-[340px] sm:min-h-[380px] lg:h-[440px] w-full overflow-hidden flex flex-col justify-end">
        {showImage ? (
          <img
            key={activeItem.id}
            src={activeItem.thumbnail!}
            alt={activeItem.title}
            referrerPolicy="no-referrer"
            onError={() => setFailedImages((prev) => ({...prev, [activeItem.id]: true}))}
            className="animate-modal-backdrop-in absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out"
          />
        ) : (
          <div
            key={activeItem.id}
            className={`animate-modal-backdrop-in absolute inset-0 h-full w-full bg-gradient-to-br ${activeItem.accentGradient}`}
          />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#161618] via-[#161618]/65 to-black/25"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#161618]/90 via-[#161618]/35 to-transparent"
        />

        {/* Hero text overlay */}
        <div className="relative z-10 p-5 pt-12 sm:p-8 lg:p-10">
          <div key={activeItem.id} className="max-w-2xl space-y-3 animate-tab-enter">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium tracking-wide text-zinc-300">
              <span className="text-rose-400">{activeItem.categoryLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{activeItem.resolution}</span>
              <span aria-hidden="true">·</span>
              <span>{activeItem.hlsTag}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDuration(activeItem.durationSec)}</span>
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight text-white text-balance sm:text-4xl">
              {activeItem.title}
            </h1>

            <p className="line-clamp-2 text-sm leading-relaxed text-zinc-300 sm:text-base">
              {activeItem.description}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onPlay(activeItem)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400 whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Phát ngay</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleSave(activeItem.id)}
                aria-pressed={isSaved}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-zinc-100 backdrop-blur-md transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-rose-400 whitespace-nowrap shrink-0"
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-rose-400 text-rose-400' : ''}`} />
                <span>{isSaved ? 'Đã lưu' : 'Lưu lại'}</span>
              </button>
            </div>
          </div>

          {/* Slide indicators & prev/next controls */}
          <div className="mt-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2" role="tablist" aria-label="Chọn tiêu điểm">
              {items.map((item, idx) => {
                const active = idx === safeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={`Xem tiêu điểm: ${item.title}`}
                    onClick={() => setActiveIndex(idx)}
                    className="flex h-8 items-center rounded-none px-1 focus-visible:outline-2 focus-visible:outline-rose-400"
                  >
                    <span
                      className={`block h-1.5 rounded-none transition-all duration-200 ${
                        active ? 'w-8 bg-rose-500' : 'w-2.5 bg-white/30 hover:bg-white/50'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Slide trước"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/15 bg-black/50 text-zinc-100 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-rose-500"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Slide tiếp theo"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/15 bg-black/50 text-zinc-100 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-rose-500"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
