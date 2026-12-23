import {useState} from 'react';
import {Bookmark, Film, Play} from 'lucide-react';
import {MediaItem, formatCompactViews, formatDuration} from '../utils/mediaCatalog';
import {resolveAppUrl} from '../utils/assetUrl';

interface MediaCardProps {
  item: MediaItem;
  isSaved: boolean;
  onPlay: (item: MediaItem) => void;
  onToggleSave: (id: string) => void;
}

export function MediaCard({item, isSaved, onPlay, onToggleSave}: MediaCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(item.thumbnail?.trim()) && !imgFailed;


  return (
    <article className="group vercel-card flex flex-col overflow-hidden rounded-none border border-white/[0.12] transition-colors duration-200 hover:border-white/35">
      <div className="relative aspect-[6/9] w-full overflow-hidden bg-black">
        <button
          type="button"
          onClick={() => onPlay(item)}
          aria-label={`Phát ${item.title}`}
          className="relative block h-full w-full text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-white"
        >
          {showImage ? (
            <img
              src={resolveAppUrl(item.thumbnail!)}
              alt={item.title}
              referrerPolicy="strict-origin-when-cross-origin"
              alt={`Ảnh bìa: ${item.title}`}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              sizes="(max-width: 420px) 50vw, 210px"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div aria-label="Ảnh thumbnail chưa có" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-zinc-800/80 via-zinc-950 to-black p-3 text-center">
              <Film className="h-7 w-7 text-zinc-500" />
              <span className="text-[10px] font-medium text-zinc-400">Đang cập nhật ảnh</span>
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-zinc-900 to-black p-3 text-center">
              <span className="border border-white/20 px-2 py-1 font-mono text-[9px] tracking-[0.18em] text-zinc-400">{item.categoryLabel}</span>
              <span className="line-clamp-4 text-sm font-semibold leading-snug text-white">{item.title}</span>
              <span className="text-[9px] text-zinc-500">Ảnh bìa nguồn chưa khả dụng</span>
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/25 to-white/[0.05] opacity-90 transition-opacity group-hover:opacity-100"
          />

          <span className="absolute inset-0 flex items-center justify-center opacity-100 transition-opacity duration-200 group-hover:opacity-100">
            <span className="flex h-10 w-10 items-center justify-center rounded-none bg-white text-black shadow-xl">
              <Play className="h-4 w-4 fill-current translate-x-0.5" />
            </span>
          </span>

          {item.approvalStatus === 'pending' && (
            <span className="absolute left-2 top-2 z-10 border border-amber-400/50 bg-black/90 px-2 py-1 font-mono text-[10px] font-semibold text-amber-200">
              Chờ Admin duyệt
            </span>
          )}
          <span className="absolute bottom-2 left-2 rounded-none border border-white/[0.14] bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-200 tabular-nums">
            {item.resolution}
          </span>

          <span className="absolute bottom-2 right-2 rounded-none border border-white/[0.14] bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
            {formatDuration(item.durationSec)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSave(item.id)}
          aria-pressed={isSaved}
          aria-label={isSaved ? `Bỏ lưu ${item.title}` : `Lưu ${item.title}`}
          className="absolute right-1.5 top-1.5 z-10 flex min-h-[38px] min-w-[38px] items-center justify-center rounded-none border border-white/[0.14] bg-black/80 text-zinc-200 backdrop-blur-md transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-white text-white' : ''}`} />
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-1.5 border-t border-white/[0.08] p-3">
        <button
          type="button"
          onClick={() => onPlay(item)}
          className="text-left focus-visible:outline-2 focus-visible:outline-white rounded-none"
        >
          <h3 className="font-display text-sm font-semibold leading-snug text-white line-clamp-1">
            {item.title}
          </h3>
        </button>

        <div className="flex items-center justify-between gap-1.5 font-mono text-[11px] text-zinc-400 tabular-nums truncate">
          <span className="text-zinc-300 truncate">{item.categoryLabel}</span>
          <span className="shrink-0">{formatCompactViews(item.views)}</span>
        </div>
      </div>
    </article>
  );
}
