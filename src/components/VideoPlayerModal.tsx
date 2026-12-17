import {useEffect, useRef, useState} from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  Bookmark,
  Check,
  Copy,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MediaItem,
  StreamQuality,
  formatCompactViews,
  formatDuration,
} from '../utils/mediaCatalog';

interface VideoPlayerModalProps {
  item: MediaItem;
  upNext: MediaItem[];
  isSaved: boolean;
  onClose: () => void;
  onSelectVideo: (item: MediaItem) => void;
  onToggleSave: (id: string) => void;
  onOpenShare: () => void;
}

const QUALITIES: StreamQuality[] = ['1080p', '720p', '480p'];
const SPEEDS = [1, 1.25, 1.5] as const;

type LiveStatus = 'connecting' | 'playing' | 'error';

export function VideoPlayerModal({
  item,
  upNext,
  isSaved,
  onClose,
  onSelectVideo,
  onToggleSave,
  onOpenShare,
}: VideoPlayerModalProps) {
  const isStreamable = Boolean(item.streamUrl);
  const isLiveStream = Boolean(item.isLive && item.streamUrl);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [quality, setQuality] = useState<StreamQuality>(item.resolution);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [imgFailed, setImgFailed] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>('connecting');
  const [liveErrorMessage, setLiveErrorMessage] = useState('');
  const [retryToken, setRetryToken] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const nativeFsActiveRef = useRef(false);

  const requestClose = () => {
    if (isClosing) {
      return;
    }
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 180);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setCurrentSec(0);
    setIsPlaying(true);
    setQuality(item.resolution);
    setImgFailed(false);
    setLiveStatus('connecting');
    setLiveErrorMessage('');
    setCopiedUrl(false);
  }, [item.id, item.resolution, retryToken]);

  // Real HLS / MP4 stream attachment for live M3U channels and imported VOD streamUrl items
  useEffect(() => {
    if (!isStreamable || !item.streamUrl) {
      return;
    }
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }

    let hls: Hls | null = null;
    let connectTimeout: number | null = null;
    let cancelled = false;
    const streamUrl = item.streamUrl;
    const lowerUrl = streamUrl.toLowerCase();

    const handlePlaying = () => {
      if (!cancelled) {
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
        }
        setLiveStatus('playing');
        setIsPlaying(true);
      }
    };

    const handleVideoError = () => {
      if (!cancelled) {
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
        }
        setLiveStatus('error');
        setLiveErrorMessage(
          'Không thể phát trực tiếp luồng này trong trình duyệt (có thể do CORS, giao thức HTTP hoặc định dạng TS). Bạn có thể sao chép URL luồng để mở bằng VLC/IINA.'
        );
      }
    };

    videoEl.addEventListener('playing', handlePlaying);
    videoEl.addEventListener('canplay', handlePlaying);
    videoEl.addEventListener('error', handleVideoError);

    if (lowerUrl.includes('.ts') && !lowerUrl.includes('.m3u8')) {
      setLiveStatus('error');
      setLiveErrorMessage(
        'Luồng phát dạng MPEG-TS (.ts) không được trình duyệt hỗ trợ trực tiếp. Hãy sao chép URL luồng để mở bằng trình phát IPTV ngoài.'
      );
      return () => {
        cancelled = true;
        videoEl.removeEventListener('playing', handlePlaying);
        videoEl.removeEventListener('canplay', handlePlaying);
        videoEl.removeEventListener('error', handleVideoError);
      };
    }

    const isDirectVideo =
      (lowerUrl.includes('.mp4') || lowerUrl.includes('.webm') || lowerUrl.includes('.mov')) &&
      !lowerUrl.includes('.m3u8');

    if (isDirectVideo) {
      videoEl.src = streamUrl;
      videoEl.muted = isMuted;
      videoEl.play().catch(() => {
        if (!cancelled) {
          setIsPlaying(false);
        }
      });
    } else if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        manifestLoadingTimeOut: 4000,
        manifestLoadingMaxRetry: 1,
        levelLoadingTimeOut: 4000,
        levelLoadingMaxRetry: 1,
        fragLoadingTimeOut: 4000,
        fragLoadingMaxRetry: 1,
      });

      connectTimeout = window.setTimeout(() => {
        if (!cancelled) {
          hls?.destroy();
          setLiveStatus((prev) => {
            if (prev === 'connecting') {
              setLiveErrorMessage(
                'Luồng phát từ máy chủ nguồn phản hồi chậm hoặc bị chặn trên trình duyệt. Bạn có thể sao chép URL để mở bằng VLC/IINA.'
              );
              return 'error';
            }
            return prev;
          });
        }
      }, 5000);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) {
          return;
        }
        videoEl.muted = isMuted;
        const playPromise = videoEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            if (!cancelled) {
              setIsPlaying(false);
            }
          });
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal && !cancelled) {
          if (connectTimeout !== null) {
            window.clearTimeout(connectTimeout);
          }
          hls?.destroy();
          setLiveStatus('error');
          setLiveErrorMessage(
            'Luồng phát từ máy chủ nguồn hiện không phản hồi hoặc bị chặn CORS trên trình duyệt.'
          );
        }
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(videoEl);
    } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = streamUrl;
      videoEl.play().catch(() => {
        if (!cancelled) {
          setIsPlaying(false);
        }
      });
    } else {
      setLiveStatus('error');
      setLiveErrorMessage('Trình duyệt hiện tại không hỗ trợ giải mã luồng HLS.');
    }

    return () => {
      cancelled = true;
      if (connectTimeout !== null) {
        window.clearTimeout(connectTimeout);
      }
      videoEl.removeEventListener('playing', handlePlaying);
      videoEl.removeEventListener('canplay', handlePlaying);
      videoEl.removeEventListener('error', handleVideoError);
      if (hls) {
        hls.destroy();
      }
      videoEl.removeAttribute('src');
      videoEl.load();
    };
  }, [isStreamable, item.streamUrl, retryToken]);

  useEffect(() => {
    if (!isStreamable || !videoRef.current) {
      return;
    }
    videoRef.current.muted = isMuted;
  }, [isStreamable, isMuted]);

  // Simulated timer for preview items without streamUrl
  useEffect(() => {
    if (isStreamable || !isPlaying) {
      return;
    }
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        if (prev + speed >= item.durationSec) {
          setIsPlaying(false);
          return item.durationSec;
        }
        return prev + speed;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isStreamable, isPlaying, speed, item.durationSec]);

  const handleExitFullscreen = () => {
    setIsFullscreen(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    nativeFsActiveRef.current = false;
  };

  const handleToggleFullscreen = () => {
    if (isFullscreen) {
      handleExitFullscreen();
      return;
    }
    setIsFullscreen(true);
    const el = viewportRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          nativeFsActiveRef.current = true;
        })
        .catch(() => {
          nativeFsActiveRef.current = false;
        });
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      if (active) {
        nativeFsActiveRef.current = true;
        setIsFullscreen(true);
      } else if (nativeFsActiveRef.current) {
        nativeFsActiveRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isFullscreen) {
          event.preventDefault();
          handleExitFullscreen();
        } else {
          requestClose();
        }
        return;
      }
      if (
        (event.key === 'f' || event.key === 'F') &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleTogglePlay = () => {
    if (isStreamable && videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setIsPlaying(false));
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleCopyStreamUrl = async () => {
    if (!item.streamUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(item.streamUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const progressPct = Math.min(100, (currentSec / Math.max(1, item.durationSec)) * 100);
  const showImage = Boolean(item.thumbnail) && !imgFailed;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          requestClose();
        }
      }}
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-6 overflow-y-auto transition-opacity duration-200 ease-out ${
        isClosing ? 'opacity-0' : 'animate-modal-backdrop-in opacity-100'
      }`}
    >
      <div
        className={`w-full max-w-5xl rounded-none border border-white/10 bg-[#1B1B1F] shadow-2xl overflow-hidden max-h-[95vh] flex flex-col transition-[transform,opacity] duration-200 ease-in ${
          isClosing
            ? 'translate-y-4 scale-[0.975] opacity-0'
            : 'animate-modal-panel-in translate-y-0 scale-100 opacity-100'
        }`}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 border-b border-white/8 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 id="player-modal-title" className="font-display text-base sm:text-lg font-semibold text-white truncate">
              {item.title}
            </h2>
            <p className="text-xs text-zinc-400 truncate">
              {isLiveStream
                ? `${item.groupTitle ?? item.categoryLabel} · ${item.hlsTag}`
                : `${item.categoryLabel} · ${item.director} · ${formatCompactViews(item.views)}`}
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Đóng trình phát"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-rose-500 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Video viewport */}
          <div
            ref={viewportRef}
            data-fullscreen={isFullscreen ? 'true' : 'false'}
            className={
              isFullscreen
                ? 'fixed inset-0 z-[55] flex flex-col bg-black'
                : 'overflow-hidden rounded-none border border-white/10 bg-black'
            }
          >
            {isFullscreen && (
              <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#141417]/95 px-4 py-2.5 sm:px-6">
                <div className="min-w-0">
                  <p className="font-display text-sm sm:text-base font-semibold text-white truncate">
                    {item.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExitFullscreen}
                  aria-label="Thoát phóng to màn hình"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-none border border-white/15 bg-white/10 px-3 text-xs font-medium text-zinc-100 hover:bg-white/20 whitespace-nowrap shrink-0"
                >
                  <Minimize2 className="h-4 w-4" />
                  <span>Thu nhỏ</span>
                </button>
              </div>
            )}

            <div
              className={
                isFullscreen
                  ? 'relative flex-1 min-h-0 w-full overflow-hidden bg-black flex items-center justify-center'
                  : 'relative aspect-video w-full overflow-hidden'
              }
            >
              {isStreamable ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted={isMuted}
                    className="h-full w-full bg-black object-contain"
                  />

                  {liveStatus === 'connecting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121215]/90 px-6 text-center">
                      <RefreshCw className="h-7 w-7 animate-spin text-rose-500" aria-hidden="true" />
                      <p className="text-sm font-medium text-zinc-200">
                        Đang kết nối luồng phát {item.hlsTag}...
                      </p>
                    </div>
                  )}

                  {liveStatus === 'error' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#121215]/95 px-6 text-center">
                      <AlertCircle className="h-8 w-8 text-amber-400" aria-hidden="true" />
                      <div className="max-w-lg space-y-1.5">
                        <p className="font-display text-base font-semibold text-white">
                          Luồng phát bị hạn chế trên trình duyệt
                        </p>
                        <p className="text-xs sm:text-sm leading-relaxed text-zinc-300">
                          {liveErrorMessage}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setRetryToken((prev) => prev + 1)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-none bg-rose-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                        >
                          <RefreshCw className="h-4 w-4" />
                          <span>Thử lại</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyStreamUrl}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/15 bg-white/10 px-4 py-2 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-white/15 whitespace-nowrap"
                        >
                          {copiedUrl ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                          <span>{copiedUrl ? 'Đã sao chép URL' : 'Sao chép URL luồng'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {showImage ? (
                    <img
                      src={item.thumbnail!}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className={`h-full w-full ${isFullscreen ? 'object-contain' : 'object-cover'} transition-transform duration-700 ${
                        isPlaying && !isFullscreen ? 'scale-[1.03]' : isPlaying ? 'scale-100' : 'scale-100 brightness-75'
                      }`}
                    />
                  ) : (
                    <div className={`h-full w-full bg-gradient-to-br ${item.accentGradient}`} />
                  )}

                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30"
                  />

                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? 'Tạm dừng phát' : 'Tiếp tục phát'}
                    className="absolute inset-0 flex items-center justify-center rounded-none focus-visible:outline-2 focus-visible:outline-rose-400"
                  >
                    {!isPlaying && (
                      <span className="flex h-16 w-16 items-center justify-center rounded-none bg-rose-600/95 text-white shadow-xl">
                        <Play className="h-7 w-7 fill-current translate-x-0.5" />
                      </span>
                    )}
                  </button>
                </>
              )}

              <div className="pointer-events-none absolute left-3 top-3 rounded-none bg-black/75 px-2.5 py-1 font-mono text-xs text-zinc-200">
                {isLiveStream
                  ? `TRỰC TIẾP · ${item.hlsTag}`
                  : isStreamable
                    ? `VOD · ${item.hlsTag}`
                    : `HLS · ${quality} · ${speed}x`}
              </div>
            </div>

            {/* Player Controls */}
            <div className={`space-y-3 bg-[#141417] px-4 py-3 ${isFullscreen ? 'shrink-0 border-t border-white/10 sm:px-6' : ''}`}>
              {!isStreamable && (
                <div className="flex items-center gap-3">
                  <label htmlFor="video-seek" className="sr-only">
                    Tiến độ phát video
                  </label>
                  <input
                    id="video-seek"
                    type="range"
                    min={0}
                    max={item.durationSec}
                    value={Math.floor(currentSec)}
                    onChange={(e) => setCurrentSec(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-rose-500"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none bg-rose-600 text-white hover:bg-rose-500 focus-visible:outline-2 focus-visible:outline-rose-400"
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsMuted((prev) => !prev)}
                    aria-label={isMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-rose-400"
                  >
                    {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>

                  {isLiveStream ? (
                    <span className="ml-1 inline-flex items-center gap-1.5 font-mono text-xs text-rose-400">
                      <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
                      LIVE
                    </span>
                  ) : isStreamable ? (
                    <span className="ml-1 font-mono text-xs text-zinc-300 tabular-nums">
                      {formatDuration(item.durationSec)}
                    </span>
                  ) : (
                    <span className="ml-1 font-mono text-xs text-zinc-300 tabular-nums">
                      {formatDuration(currentSec)} / {formatDuration(item.durationSec)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isStreamable ? (
                    <button
                      type="button"
                      onClick={handleCopyStreamUrl}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-none border border-white/10 bg-white/5 px-3 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedUrl ? 'Đã sao chép' : 'Sao chép M3U8'}</span>
                    </button>
                  ) : (
                    <>
                      <div className="flex items-center rounded-none border border-white/10 bg-black/40 p-1" role="group" aria-label="Chất lượng luồng phát">
                        {QUALITIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setQuality(q)}
                            className={`min-h-[36px] rounded-none px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              quality === q
                                ? 'bg-rose-600 text-white'
                                : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                          >
                            {q}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const nextIdx = (SPEEDS.indexOf(speed) + 1) % SPEEDS.length;
                          setSpeed(SPEEDS[nextIdx]);
                        }}
                        aria-label="Đổi tốc độ phát"
                        className="min-h-[44px] rounded-none border border-white/10 bg-white/5 px-3 font-mono text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
                      >
                        {speed}x
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    aria-pressed={isFullscreen}
                    aria-label={isFullscreen ? 'Thu nhỏ màn hình' : 'Phóng to màn hình'}
                    title={isFullscreen ? 'Thu nhỏ màn hình (F)' : 'Phóng to màn hình (F)'}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-none border border-white/10 bg-white/5 px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-rose-400 whitespace-nowrap"
                  >
                    {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                    <span className="hidden sm:inline">{isFullscreen ? 'Thu nhỏ' : 'Phóng to'}</span>
                  </button>
                </div>
              </div>

              {!isStreamable && (
                <div className="h-0.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{width: `${progressPct}%`}}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Info + actions */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-2xl space-y-1.5">
              <p className="text-sm leading-relaxed text-zinc-300">{item.description}</p>
              <p className="text-xs text-zinc-400">
                {isLiveStream
                  ? `Nhóm kênh: ${item.groupTitle ?? item.categoryLabel} · Giao thức ${item.hlsTag}`
                  : `Năm phát hành ${item.year} · Chuẩn phát ${item.hlsTag}`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onToggleSave(item.id)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-white/10 whitespace-nowrap"
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-rose-500 text-rose-500' : ''}`} />
                <span>{isSaved ? 'Đã lưu' : isLiveStream ? 'Lưu kênh' : 'Lưu video'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenShare}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-white/10 whitespace-nowrap"
              >
                <Share2 className="h-4 w-4" />
                <span>Chia sẻ</span>
              </button>
            </div>
          </div>

          {/* Up Next */}
          {upNext.length > 0 && (
            <div className="space-y-3 border-t border-white/8 pt-4">
              <h3 className="font-display text-sm font-semibold text-zinc-200">
                {isLiveStream ? 'Kênh phát cùng nhóm' : 'Đề xuất tiếp theo'}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {upNext.map((nextItem) => (
                  <button
                    key={nextItem.id}
                    type="button"
                    onClick={() => onSelectVideo(nextItem)}
                    className="flex items-center gap-3 rounded-none border border-white/8 bg-[#161618] p-2.5 text-left transition-colors hover:border-white/15 hover:bg-[#222228]"
                  >
                    <UpNextThumb item={nextItem} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-100 truncate">{nextItem.title}</p>
                      <p className="mt-0.5 font-mono text-xs text-zinc-400 tabular-nums truncate">
                        {nextItem.isLive
                          ? `${nextItem.groupTitle ?? 'Trực tiếp'} · LIVE`
                          : `${nextItem.categoryLabel} · ${formatDuration(nextItem.durationSec)}`}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UpNextThumb({item}: {item: MediaItem}) {
  const [failed, setFailed] = useState(false);

  if (item.thumbnail && !failed) {
    return (
      <div className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-none bg-zinc-900">
        <img
          src={item.thumbnail}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`h-full w-full ${item.isLive ? 'object-contain bg-[#90909A]/90 p-1.5' : 'object-cover'}`}
        />
      </div>
    );
  }

  return (
    <div className={`flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-none bg-gradient-to-br ${item.accentGradient}`}>
      <span className="font-mono text-[10px] text-zinc-400">
        {item.isLive ? 'LIVE' : 'VOD'}
      </span>
    </div>
  );
}
