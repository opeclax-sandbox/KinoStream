import {useState} from 'react';
import {Bookmark, Play, Radio} from 'lucide-react';
import {M3uChannel} from '../utils/m3uParser';

interface LiveChannelCardProps {
  channel: M3uChannel;
  isSaved: boolean;
  onPlay: (channel: M3uChannel) => void;
  onToggleSave: (id: string) => void;
}

export function LiveChannelCard({
  channel,
  isSaved,
  onPlay,
  onToggleSave,
}: LiveChannelCardProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const showLogo = Boolean(channel.logoUrl) && !logoFailed;

  return (
    <article className="group flex flex-col overflow-hidden rounded-none border border-white/8 bg-[#1E1E22] transition-colors duration-200 hover:border-white/15 hover:bg-[#232329]">
      <div className="relative aspect-video w-full overflow-hidden bg-gradient-to-br from-[#232329] via-[#1B1B20] to-[#141417]">
        <button
          type="button"
          onClick={() => onPlay(channel)}
          aria-label={`Xem kênh ${channel.name}`}
          className="relative flex h-full w-full items-center justify-center p-4 sm:p-6 text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-rose-500"
        >
          {showLogo ? (
            <div className="flex h-12 w-24 sm:h-16 sm:w-32 items-center justify-center rounded-none border border-white/15 bg-[#90909A]/90 p-2 sm:p-2.5 shadow-md transition-transform duration-300 group-hover:scale-105">
              <img
                src={channel.logoUrl!}
                alt={channel.name}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex h-12 w-12 sm:h-16 sm:w-16 items-center justify-center rounded-none border border-white/10 bg-white/5 text-rose-400 transition-transform duration-300 group-hover:scale-105">
              <Radio className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
            </div>
          )}

          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20 opacity-80 transition-opacity group-hover:opacity-100"
          />

          <span className="absolute left-2 top-2 sm:left-3 sm:top-3 inline-flex items-center gap-1.5 rounded-none bg-black/70 px-2 py-0.5 font-mono text-[10px] sm:text-[11px] font-medium text-zinc-100">
            <span className="h-1.5 w-1.5 rounded-none bg-rose-500" aria-hidden="true" />
            TRỰC TIẾP
          </span>

          <span className="absolute bottom-2 right-2 sm:bottom-2.5 sm:right-2.5 rounded-none bg-black/80 px-2 py-0.5 font-mono text-[11px] sm:text-xs font-medium text-zinc-200">
            {channel.protocol}
          </span>

          <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="flex h-11 w-11 items-center justify-center rounded-none bg-rose-600/95 text-white shadow-lg">
              <Play className="h-5 w-5 fill-current translate-x-0.5" />
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSave(channel.id)}
          aria-pressed={isSaved}
          aria-label={isSaved ? `Bỏ lưu ${channel.name}` : `Lưu ${channel.name}`}
          className="absolute right-2 top-2 z-10 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none bg-black/60 text-zinc-100 backdrop-blur-sm transition-colors hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-rose-400"
        >
          <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-rose-500 text-rose-500' : ''}`} />
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3 sm:p-4">
        <div>
          <button
            type="button"
            onClick={() => onPlay(channel)}
            className="w-full text-left focus-visible:outline-2 focus-visible:outline-rose-500 rounded-none"
          >
            <h3 className="font-display text-sm sm:text-base font-semibold leading-snug text-zinc-100 transition-colors group-hover:text-white line-clamp-1">
              {channel.name}
            </h3>
          </button>
          <p className="mt-1 text-[11px] sm:text-xs text-zinc-400 line-clamp-1">{channel.groupLabel}</p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] sm:text-xs text-zinc-400 tabular-nums">
          <span className="text-zinc-300 truncate">{channel.group}</span>
          <span className="font-mono text-[10px] sm:text-[11px] text-zinc-400 shrink-0">
            {channel.isHttps ? 'HTTPS' : 'HTTP'}
          </span>
        </div>
      </div>
    </article>
  );
}
