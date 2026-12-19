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
    <article className="group vercel-card flex flex-col overflow-hidden rounded-none border border-white/[0.12] transition-colors duration-200 hover:border-white/35">
      <div className="relative aspect-[6/9] w-full overflow-hidden bg-gradient-to-b from-white/[0.06] via-[#070709] to-black">
        <button
          type="button"
          onClick={() => onPlay(channel)}
          aria-label={`Xem kênh ${channel.name}`}
          className="relative flex h-full w-full items-center justify-center p-4 text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-white"
        >
          {showLogo ? (
            <div className="flex h-16 w-28 items-center justify-center rounded-none border border-white/[0.16] bg-[#90909A]/95 p-2 shadow-lg transition-transform duration-300 group-hover:scale-105">
              <img
                src={channel.logoUrl!}
                alt={channel.name}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-none border border-white/[0.16] bg-white/[0.05] text-white transition-transform duration-300 group-hover:scale-105">
              <Radio className="h-6 w-6" aria-hidden="true" />
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-transparent to-white/[0.04]"
          />

          <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-none border border-white/[0.14] bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
            <span className="h-1.5 w-1.5 rounded-none bg-rose-500" aria-hidden="true" />
            LIVE
          </span>

          <span className="absolute bottom-2 right-2 rounded-none border border-white/[0.14] bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-200">
            {channel.protocol}
          </span>

          <span className="absolute inset-0 flex items-center justify-center opacity-100 transition-opacity duration-200 group-hover:opacity-100">
            <span className="flex h-10 w-10 items-center justify-center rounded-none bg-white text-black shadow-xl">
              <Play className="h-4 w-4 fill-current translate-x-0.5" />
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSave(channel.id)}
          aria-pressed={isSaved}
          aria-label={isSaved ? `Bỏ lưu ${channel.name}` : `Lưu ${channel.name}`}
          className="absolute right-1.5 top-1.5 z-10 flex min-h-[38px] min-w-[38px] items-center justify-center rounded-none border border-white/[0.14] bg-black/80 text-zinc-200 backdrop-blur-md transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-white text-white' : ''}`} />
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-1.5 border-t border-white/[0.08] p-3">
        <button
          type="button"
          onClick={() => onPlay(channel)}
          className="w-full text-left focus-visible:outline-2 focus-visible:outline-white rounded-none"
        >
          <h3 className="font-display text-sm font-semibold leading-snug text-white line-clamp-1">
            {channel.name}
          </h3>
        </button>

        <div className="flex items-center justify-between gap-1.5 font-mono text-[11px] text-zinc-400 tabular-nums">
          <span className="text-zinc-300 truncate">{channel.groupLabel}</span>
          <span className="shrink-0">{channel.isHttps ? 'HTTPS' : 'HTTP'}</span>
        </div>
      </div>
    </article>
  );
}
