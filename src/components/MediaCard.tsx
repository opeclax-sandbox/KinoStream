import {useState} from 'react';
import {Bookmark, Film, Play} from 'lucide-react';
import {MediaItem, formatCompactViews, formatDuration} from '../utils/mediaCatalog';

interface MediaCardProps {
  item: MediaItem;
  isSaved: boolean;
  onPlay: (item: MediaItem) => void;
  onToggleSave: (id: string) => void;
}

export function MediaCard({item, isSaved, onPlay, onToggleSave}: MediaCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(item.thumbnail) && !imgFailed;

  return (
    <article className="group flex flex-col overflow-hidden rounded-none border border-white/8 bg-[#1E1E22] transition-colors duration-200 hover:border-white/15 hover:bg-[#232329]">
      <div className="relative aspect-video w-full overflow-hidden bg-[#18181B]">
        <button
          type="button"
          onClick={() => onPlay(item)}
          aria-label={`Phát ${item.title}`}
          className="relative block h-full w-full text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-rose-500"
        >
          {showImage ? (
            <img
              src={item.thumbnail!}
              alt={item.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div className={`flex h-full w-full flex-col justify-between bg-gradient-to-br ${item.accentGradient} p-4`}>
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>{item.categoryLabel}</span>
                <Film className="h-4 w-4 text-zinc-500" aria-hidden="true" />
              </div>
              <p className="font-display text-base font-semibold leading-snug text-zinc-100 line-clamp-2">
                {item.title}
              </p>
            </div>
          )}

          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-80 transition-opacity group-hover:opacity-100"
          />

          <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="flex h-11 w-11 items-center justify-center rounded-none bg-rose-600/95 text-white shadow-lg">
              <Play className="h-5 w-5 fill-current translate-x-0.5" />
            </span>
          </span>

          <span className="absolute bottom-2 right-2 rounded-none bg-black/80 px-2 py-0.5 font-mono text-[11px] sm:text-xs font-medium text-zinc-100 tabular-nums">
            {formatDuration(item.durationSec)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSave(item.id)}
          aria-pressed={isSaved}
          aria-label={isSaved ? `Bỏ lưu ${item.title}` : `Lưu ${item.title}`}
          className="absolute right-2 top-2 z-10 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-none bg-black/60 text-zinc-100 backdrop-blur-sm transition-colors hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-rose-400"
        >
          <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-rose-500 text-rose-500' : ''}`} />
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3 sm:p-4">
        <div>
          <button
            type="button"
            onClick={() => onPlay(item)}
            className="text-left focus-visible:outline-2 focus-visible:outline-rose-500 rounded-none"
          >
            <h3 className="font-display text-sm sm:text-base font-semibold leading-snug text-zinc-100 transition-colors group-hover:text-white line-clamp-1">
              {item.title}
            </h3>
          </button>
          <p className="mt-1 text-[11px] sm:text-xs text-zinc-400 line-clamp-1">{item.subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 pt-1 text-[11px] sm:text-xs text-zinc-400 tabular-nums truncate">
          <span className="text-zinc-300 truncate">{item.categoryLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{item.resolution}</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline truncate">{formatCompactViews(item.views)}</span>
        </div>
      </div>
    </article>
  );
}
