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
  const canPlay = item.approvalStatus === 'approved';

  return (
    <article className="group vercel-card flex min-w-0 flex-col overflow-hidden border border-white/[0.12] transition-colors hover:border-white/35">
      <div className="relative aspect-[6/9] w-full overflow-hidden bg-black">
        <button type="button" onClick={() => { if (canPlay) onPlay(item); }} disabled={!canPlay} aria-label={canPlay ? `Phát ${item.title}` : `Nguồn phát chưa xác minh: ${item.title}`} aria-disabled={!canPlay} className="relative block h-full w-full text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-white disabled:cursor-default">
          {showImage ? (
            <img src={resolveAppUrl(item.thumbnail!)} alt={`Ảnh bìa: ${item.title}`} referrerPolicy="strict-origin-when-cross-origin" loading="lazy" decoding="async" sizes="(max-width: 420px) 50vw, 210px" onError={() => setImgFailed(true)} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
          ) : (
            <div aria-label="Ảnh bìa nguồn chưa khả dụng" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-zinc-900 to-black p-3 text-center">
              <Film className="h-7 w-7 text-zinc-500" />
              <span className="border border-white/20 px-2 py-1 font-mono text-[9px] tracking-[0.18em] text-zinc-400">{item.categoryLabel}</span>
              <span className="line-clamp-4 text-sm font-semibold leading-snug text-white">{item.title}</span>
              <span className="text-[9px] text-zinc-500">Ảnh bìa nguồn chưa khả dụng</span>
            </div>
          )}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />
          {canPlay ? <span className="absolute inset-0 flex items-center justify-center"><span className="flex h-10 w-10 items-center justify-center bg-white text-black shadow-xl"><Play className="h-4 w-4 fill-current translate-x-0.5" /></span></span> : <span className="absolute inset-x-2 bottom-10 border border-white/20 bg-black/85 px-2 py-1 text-center font-mono text-[9px] tracking-wide text-zinc-300">NGUỒN PHÁT CHƯA XÁC MINH</span>}
          <span className="absolute bottom-2 left-2 border border-white/[0.14] bg-black/85 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">{item.resolution}</span>
          <span className="absolute bottom-2 right-2 border border-white/[0.14] bg-black/85 px-1.5 py-0.5 font-mono text-[10px] text-white">{formatDuration(item.durationSec)}</span>
        </button>
        <button type="button" onClick={() => onToggleSave(item.id)} aria-pressed={isSaved} aria-label={isSaved ? `Bỏ lưu ${item.title}` : `Lưu ${item.title}`} className="absolute right-1.5 top-1.5 z-10 flex min-h-[38px] min-w-[38px] items-center justify-center border border-white/[0.14] bg-black/80 text-zinc-200"><Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-white text-white' : ''}`} /></button>
      </div>
      <div className="flex flex-1 flex-col justify-between gap-1.5 border-t border-white/[0.08] p-3">
        <button type="button" onClick={() => { if (canPlay) onPlay(item); }} disabled={!canPlay} aria-disabled={!canPlay} className="text-left focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default"><h3 className="line-clamp-2 font-display text-sm font-semibold leading-snug text-white">{item.title}</h3></button>
        <div className="flex items-center justify-between gap-1.5 truncate font-mono text-[11px] text-zinc-400"><span className="truncate text-zinc-300">{item.categoryLabel}</span><span className="shrink-0">{formatCompactViews(item.views)}</span></div>
      </div>
    </article>
  );
}
