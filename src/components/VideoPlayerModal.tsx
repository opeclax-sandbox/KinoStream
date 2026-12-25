import {useEffect, useRef, useState} from 'react';
import type Hls from 'hls.js';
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
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MediaItem,
  StreamQuality,
  formatCompactViews,
  formatDuration,
  nextPlaybackSourceIndex,
} from '../utils/mediaCatalog';
import {resolveAppUrl} from '../utils/assetUrl';

interface VideoPlayerModalProps {
  item: MediaItem;
  upNext: MediaItem[];
  isSaved: boolean;
  onClose: () => void;
  onSelectVideo: (item: MediaItem) => void;
  onToggleSave: (id: string) => void;
  onOpenShare: () => void;
  embedded?: boolean;
}

const DEMO_QUALITIES: StreamQuality[] = ['1080p', '720p', '480p'];
const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;

function qualityLabel(height: number): string {
  if (height >= 2160) return '4K';
  if (height >= 1440) return '1440p';
  return `${height}p`;
}

function playbackErrorName(error: unknown): string {
  return error && typeof error === 'object' && 'name' in error
    ? String((error as {name?: unknown}).name || '')
    : '';
}

type PlaybackStatus = 'connecting' | 'playing' | 'ready' | 'error';

export function VideoPlayerModal({
  item,
  upNext,
  isSaved,
  onClose,
  onSelectVideo,
  onToggleSave,
  onOpenShare,
  embedded = false,
}: VideoPlayerModalProps) {
  const streamSources = item.streamSources?.length ? item.streamSources : item.streamUrl ? [{url: item.streamUrl, label: 'Nguồn chính'}] : [];
  const [sourceIndex, setSourceIndex] = useState(0);
  const activeSource = streamSources[Math.min(sourceIndex, Math.max(0, streamSources.length - 1))];
  const activeStreamUrl = activeSource?.url || item.streamUrl;
  const isStreamable = Boolean(activeStreamUrl);
  
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [isPlaying, setIsPlaying] = useState(Boolean(item.streamUrl || item.streamSources?.length));
  const [isMuted, setIsMuted] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [quality, setQuality] = useState<string>(isStreamable ? 'auto' : item.resolution);
  const [availableQualities, setAvailableQualities] = useState<Array<{label: string; level: number}>>([]);
  const [currentQuality, setCurrentQuality] = useState('Auto');
  const [streamDuration, setStreamDuration] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [imgFailed, setImgFailed] = useState(false);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('connecting');
  const [playbackErrorMessage, setPlaybackErrorMessage] = useState('');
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
    setSourceIndex(0);
    setCurrentSec(0);
    setIsPlaying(isStreamable);
    setQuality(isStreamable ? 'auto' : item.resolution);
    setAvailableQualities([]);
    setCurrentQuality('Auto');
    setStreamDuration(0);
    setImgFailed(false);
    setPlaybackStatus('connecting');
    setPlaybackErrorMessage('');
    setCopiedUrl(false);
  }, [item.id, item.resolution, item.streamUrl, retryToken]);

  useEffect(() => {
    if (!isStreamable || !activeStreamUrl) {
      return;
    }
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }

    let hls: Hls | null = null;
    let connectTimeout: number | null = null;
    let cancelled = false;
    const streamUrl = activeStreamUrl;
    const advanceSource = () => {
      const nextIndex = nextPlaybackSourceIndex(sourceIndex, streamSources.length);
      setIsPlaying(false);
      if (nextIndex !== null) {
        setSourceIndex(nextIndex);
        setCurrentSec(0);
        setPlaybackStatus('connecting');
        setPlaybackErrorMessage('Nguồn hiện tại không phát được. Đang thử nguồn dự phòng tiếp theo…');
      } else {
        setPlaybackStatus('error');
        setPlaybackErrorMessage('Không có nguồn phát nào trong danh sách có thể phát video này.');
      }
    };
    const lowerUrl = streamUrl.toLowerCase();

    const handlePlaying = () => {
      if (!cancelled) {
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
        }
        setPlaybackStatus('playing');
        setIsPlaying(true);
      }
    };

    const handleVideoError = () => {
      if (!cancelled) {
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
        }
        advanceSource();
      }
    };

    const handlePlayRejected = (error: unknown) => {
      if (cancelled) return;
      const name = playbackErrorName(error);
      setIsPlaying(false);
      if (name === 'AbortError') return;
      if (name === 'NotAllowedError') {
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        setPlaybackStatus('ready');
        setPlaybackErrorMessage('Safari trên iPhone có thể chặn tự động phát. Chạm nút PHÁT VIDEO để bắt đầu.');
        return;
      }
      advanceSource();
    };

    // Only the actual "playing" event confirms that this source is working.
    videoEl.addEventListener('playing', handlePlaying);
    videoEl.addEventListener('error', handleVideoError);
    // Direct MP4/WebM and native HLS can stall without firing an error event.
    // Treat a source as unavailable if it never becomes playable.
    connectTimeout = window.setTimeout(() => {
      if (!cancelled) advanceSource();
    }, 15000);

    if (lowerUrl.includes('.ts') && !lowerUrl.includes('.m3u8')) {
      advanceSource();
      return () => {
        cancelled = true;
        videoEl.removeEventListener('playing', handlePlaying);
        videoEl.removeEventListener('error', handleVideoError);
      };
    }

    const isDirectVideo =
      (lowerUrl.includes('.mp4') || lowerUrl.includes('.webm') || lowerUrl.includes('.mov')) &&
      !lowerUrl.includes('.m3u8');

    if (isDirectVideo) {
      setAvailableQualities([{label: 'Auto', level: -1}]);
      setCurrentQuality('Nguồn gốc');
      videoEl.src = streamUrl;
      videoEl.muted = isMuted;
      videoEl.play().catch(handlePlayRejected);
    } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      // Prefer native HLS where available (notably Safari) without loading hls.js.
      videoEl.src = streamUrl;
      videoEl.play().catch(handlePlayRejected);
    } else {
      // hls.js is large; load it only after a user opens an HLS stream.
      const startHlsPlayback = async () => {
        try {
          const {default: HlsModule} = await import('hls.js');
          if (cancelled) return;
          if (!HlsModule.isSupported()) {
            advanceSource();
            return;
          }

          hls = new HlsModule({
            enableWorker: true,
            lowLatencyMode: true,
            manifestLoadingTimeOut: 4000,
            manifestLoadingMaxRetry: 1,
            levelLoadingTimeOut: 4000,
            levelLoadingMaxRetry: 1,
            fragLoadingTimeOut: 4000,
            fragLoadingMaxRetry: 1,
          });

          hlsRef.current = hls;
          hls.on(HlsModule.Events.MANIFEST_PARSED, () => {
            if (cancelled) return;
            const byLabel = new Map<string, {label: string; level: number}>();
            hls?.levels.forEach((level, index) => {
              if (level.height > 0) {
                const label = qualityLabel(level.height);
                const existing = byLabel.get(label);
                if (!existing || hls!.levels[existing.level].height < level.height) {
                  byLabel.set(label, {label, level: index});
                }
              }
            });
            const choices = Array.from(byLabel.values()).sort((a, b) => hls!.levels[a.level].height - hls!.levels[b.level].height);
            setAvailableQualities([{label: 'Auto', level: -1}, ...choices]);
            setCurrentQuality('Auto');
            videoEl.muted = isMuted;
            const playPromise = videoEl.play();
            if (playPromise && typeof playPromise.catch === 'function') {
              playPromise.catch(handlePlayRejected);
            }
          });

          hls.on(HlsModule.Events.LEVEL_SWITCHED, (_event, data) => {
            const level = hls?.levels[data.level];
            if (level?.height) setCurrentQuality(qualityLabel(level.height));
          });

          hls.on(HlsModule.Events.ERROR, (_event, data) => {
            if (data.fatal && !cancelled) {
              if (connectTimeout !== null) window.clearTimeout(connectTimeout);
              hls?.destroy();
              advanceSource();
            }
          });

          hls.loadSource(streamUrl);
          hls.attachMedia(videoEl);
        } catch {
          if (!cancelled) {
            advanceSource();
          }
        }
      };
      void startHlsPlayback();
    }

    return () => {
      cancelled = true;
      if (connectTimeout !== null) {
        window.clearTimeout(connectTimeout);
      }
      videoEl.removeEventListener('playing', handlePlaying);
      videoEl.removeEventListener('error', handleVideoError);
      if (hls) {
        hls.destroy();
      }
      if (hlsRef.current === hls) hlsRef.current = null;
      videoEl.removeAttribute('src');
      videoEl.load();
    };
  }, [isStreamable, activeStreamUrl, sourceIndex, retryToken]);

  useEffect(() => {
    if (!isStreamable || !videoRef.current) return;
    videoRef.current.muted = isMuted;
  }, [isStreamable, isMuted]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!isStreamable || !videoEl) return;
    const updateDuration = () => {
      if (Number.isFinite(videoEl.duration)) setStreamDuration(videoEl.duration);
    };
    videoEl.addEventListener('durationchange', updateDuration);
    videoEl.addEventListener('loadedmetadata', updateDuration);
    return () => {
      videoEl.removeEventListener('durationchange', updateDuration);
      videoEl.removeEventListener('loadedmetadata', updateDuration);
    };
  }, [isStreamable, activeStreamUrl, retryToken]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, isStreamable]);

  useEffect(() => {
    if (quality === 'auto') {
      if (hlsRef.current) hlsRef.current.currentLevel = -1;
      return;
    }
    const selected = availableQualities.find((entry) => entry.label === quality);
    if (selected && hlsRef.current) hlsRef.current.currentLevel = selected.level;
  }, [quality, availableQualities]);

  const handleExitFullscreen = () => {
    setIsFullscreen(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (screen.orientation && 'unlock' in screen.orientation) {
      screen.orientation.unlock();
    }
    nativeFsActiveRef.current = false;
  };

  const handleToggleFullscreen = () => {
    if (isFullscreen) {
      handleExitFullscreen();
      return;
    }

    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const videoEl = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitSupportsFullscreen?: boolean;
      webkitDisplayingFullscreen?: boolean;
    }) | null;
    if (isIOS && isStreamable && videoEl?.webkitSupportsFullscreen && videoEl.webkitEnterFullscreen) {
      try {
        videoEl.webkitEnterFullscreen();
        if (videoEl.webkitDisplayingFullscreen) return;
      } catch {
        // Native entry can fail when the video is not ready. Use CSS fullscreen.
      }
    }
    setIsFullscreen(true);
    if (isIOS) return;

    const el = viewportRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          nativeFsActiveRef.current = true;
          if (screen.orientation && 'lock' in screen.orientation) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        })
        .catch(() => {
          nativeFsActiveRef.current = false;
        });
    }
  };

  useEffect(() => {
    const videoEl = videoRef.current;
    const onNativeBegin = () => setIsFullscreen(true);
    const onNativeEnd = () => setIsFullscreen(false);
    videoEl?.addEventListener('webkitbeginfullscreen', onNativeBegin);
    videoEl?.addEventListener('webkitendfullscreen', onNativeEnd);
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
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      videoEl?.removeEventListener('webkitbeginfullscreen', onNativeBegin);
      videoEl?.removeEventListener('webkitendfullscreen', onNativeEnd);
    };
  }, [isStreamable]);

  useEffect(() => {
    if (!isFullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isFullscreen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isFullscreen) {
          event.preventDefault();
          handleExitFullscreen();
        } else if (embedded) {
          onClose();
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

  const handleSeek = (nextTime: number) => {
    const limit = isStreamable ? streamDuration : item.durationSec;
    const next = Math.max(0, Math.min(limit || 0, nextTime));
    if (isStreamable && videoRef.current && true) videoRef.current.currentTime = next;
    setCurrentSec(next);
  };

  const handleTogglePlay = () => {
    if (isStreamable && videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current
          .play()
          .then(() => {
            setIsPlaying(true);
            setPlaybackStatus('playing');
            setPlaybackErrorMessage('');
          })
          .catch((error: unknown) => {
            setIsPlaying(false);
            if (playbackErrorName(error) === 'NotAllowedError') {
              setPlaybackStatus('ready');
              setPlaybackErrorMessage('Trình duyệt đã chặn tự động phát. Chạm PHÁT VIDEO để thử lại.');
            } else {
              setPlaybackStatus('error');
              setPlaybackErrorMessage('Trình duyệt không thể bắt đầu phát nguồn video này.');
            }
          });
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

  const displayDuration = isStreamable ? streamDuration : item.durationSec;
  const progressPct = Math.min(100, (currentSec / Math.max(1, displayDuration)) * 100);
  const showImage = Boolean(item.thumbnail) && !imgFailed;

  return (
    <div
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-labelledby="player-modal-title"
      onClick={(e) => {
        if (!embedded && e.target === e.currentTarget) requestClose();
      }}
      className={embedded && !isFullscreen ? 'w-full' : `fixed inset-0 z-50 flex ${isFullscreen ? 'items-stretch justify-center overflow-hidden' : 'items-end justify-center'} bg-black/90 backdrop-blur-md transition-opacity duration-200 ease-out ${
        isClosing ? 'opacity-0' : 'animate-modal-backdrop-in opacity-100'
      }`}
    >
      <div
        className={embedded && !isFullscreen ? 'vercel-gloss w-full overflow-hidden border border-white/[0.16] bg-black' : `vercel-gloss box-border min-w-0 w-full ${isFullscreen ? 'h-[100dvh] max-h-[100dvh] max-w-none border-0 pb-[env(safe-area-inset-bottom)]' : 'max-w-[420px] max-h-[94dvh] border-x border-t'} rounded-none border-white/[0.16] shadow-2xl overflow-hidden flex flex-col transition-[transform,opacity] duration-200 ease-in ${
          isClosing
            ? 'translate-y-4 scale-[0.98] opacity-0'
            : 'animate-modal-panel-in translate-y-0 scale-100 opacity-100'
        }`}
      >
        {/* Top bar */}
        <div className={`${isFullscreen ? 'hidden' : 'flex'} items-center justify-between gap-3 border-b border-white/[0.1] px-4 py-3`}>
          <div className="min-w-0">
            <h2 id="player-modal-title" className="font-display text-base font-semibold text-white truncate">
              {item.title}
            </h2>
            <p className="font-mono text-[11px] text-zinc-400 truncate">
              {`${item.categoryLabel} · ${formatCompactViews(item.views)}`}
            </p>
          </div>
          <button
            type="button"
            onClick={embedded ? onClose : requestClose}
            aria-label="Đóng trình phát"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/[0.12] bg-black text-zinc-300 transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`${isFullscreen ? 'flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden overscroll-contain p-0 space-y-0' : 'min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-contain p-4 space-y-4'}`}>
          {/* Video viewport */}
          <div
            ref={viewportRef}
            data-fullscreen={isFullscreen ? 'true' : 'false'}
            className={
              isFullscreen
                ? 'relative z-[55] flex min-h-0 flex-1 flex-col overflow-hidden bg-black'
                : 'overflow-hidden rounded-none border border-white/[0.14] bg-black'
            }
          >
            {isFullscreen && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.12] bg-black/95 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-white truncate">
                    {item.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExitFullscreen}
                  aria-label="Thoát phóng to màn hình"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-none border border-white/[0.18] bg-black px-3 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap shrink-0"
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
                  : 'relative aspect-video w-full overflow-hidden bg-black'
              }
            >
              {isStreamable ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted={isMuted}
                    className="h-full w-full min-w-0 bg-black object-contain"
                    onWaiting={() => setPlaybackStatus('connecting')}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                  />

                  {playbackStatus === 'ready' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 px-4 text-center">
                      <p className="max-w-xs text-xs leading-relaxed text-zinc-300">{playbackErrorMessage}</p>
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        className="inline-flex min-h-[48px] items-center gap-2 border border-white bg-white px-5 text-xs font-bold tracking-wider text-black"
                      >
                        <Play className="h-4 w-4" />
                        PHÁT VIDEO
                      </button>
                    </div>
                  )}

                  {playbackStatus === 'connecting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/90 px-4 text-center">
                      <RefreshCw className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
                      <p className="font-mono text-xs text-zinc-300">
                        Đang kết nối {activeSource?.label || item.hlsTag}...
                      </p>
                    </div>
                  )}

                  {playbackStatus === 'error' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/95 px-4 text-center">
                      <AlertCircle className="h-6 w-6 text-amber-400" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="font-display text-sm font-semibold text-white">
                          Luồng phát bị hạn chế trên trình duyệt
                        </p>
                        <p className="text-xs leading-relaxed text-zinc-400 line-clamp-3">
                          {playbackErrorMessage}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => { setSourceIndex(0); setRetryToken((prev) => prev + 1); }}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-none bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 whitespace-nowrap"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Thử lại</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyStreamUrl}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-none border border-white/[0.18] bg-black px-3.5 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
                        >
                          {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedUrl ? 'Đã sao chép' : 'Sao chép URL'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {showImage ? (
                    <img
                      src={resolveAppUrl(item.thumbnail!)}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className={`h-full w-full ${isFullscreen ? 'object-contain' : 'object-cover'} transition-transform duration-700 ${
                        isPlaying && !isFullscreen ? 'scale-[1.03]' : isPlaying ? 'scale-100' : 'scale-100 brightness-75'
                      }`}
                    />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-b from-white/[0.06] to-black" />
                  )}

                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30"
                  />

                  <div className="absolute inset-x-3 bottom-3 text-center font-mono text-[11px] text-white drop-shadow-lg">
                    Bản xem trước tĩnh · Chưa có nguồn video
                  </div>
                </>
              )}

              <div className="pointer-events-none absolute left-2.5 top-2.5 rounded-none border border-white/[0.14] bg-black/85 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                {isStreamable ? `VOD · ${currentQuality}` : 'PREVIEW · STILL IMAGE'}
              </div>
            </div>

            {/* Player Controls */}
            <div className={`space-y-3 border-t border-white/[0.1] bg-[#060606] px-3 py-3 ${isFullscreen ? 'shrink-0 pb-[calc(env(safe-area-inset-bottom)+12px)]' : ''}`}>
              {!false && (
                <div className="flex items-center gap-3">
                  <label htmlFor="video-seek" className="sr-only">
                    Tiến độ phát video
                  </label>
                  <input
                    id="video-seek"
                    type="range"
                    min={0}
                    max={Math.max(1, displayDuration)}
                    value={Math.min(Math.floor(currentSec), Math.max(1, displayDuration))}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    className="h-1 w-full cursor-pointer accent-white"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {!false && (
                    <button type="button" onClick={() => handleSeek(currentSec - 10)} aria-label="Lùi 10 giây" className="flex min-h-[40px] min-w-[36px] items-center justify-center rounded-none border border-white/[0.14] bg-black text-zinc-200 hover:border-white/35">
                      <SkipBack className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none bg-white text-black hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-white"
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                  </button>

                  {!false && (
                    <button type="button" onClick={() => handleSeek(currentSec + 10)} aria-label="Tiến 10 giây" className="flex min-h-[40px] min-w-[36px] items-center justify-center rounded-none border border-white/[0.14] bg-black text-zinc-200 hover:border-white/35">
                      <SkipForward className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsMuted((prev) => !prev)}
                    aria-label={isMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/[0.14] bg-black text-zinc-200 hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
                  >
                    {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>

                  {isStreamable ? (
                    <span className="ml-1 font-mono text-[11px] text-zinc-300 tabular-nums">
                      {formatDuration(currentSec)} / {formatDuration(displayDuration)}
                    </span>
                  ) : (
                    <span className="ml-1 font-mono text-[11px] text-zinc-300 tabular-nums">
                      {formatDuration(currentSec)} / {formatDuration(item.durationSec)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {isStreamable ? (
                    <>
                    <select value={quality} onChange={(e) => setQuality(e.target.value)} aria-label="Chất lượng video" disabled={availableQualities.length <= 1} className="min-h-[40px] max-w-[112px] rounded-none border border-white/[0.14] bg-black px-2 text-xs font-mono text-zinc-200 disabled:opacity-60">
                      {availableQualities.length ? availableQualities.map((entry) => <option key={entry.label} value={entry.label === 'Auto' ? 'auto' : entry.label}>{entry.label}</option>) : <option value="auto">Auto</option>}
                    </select>
                    <button
                      type="button"
                      onClick={handleCopyStreamUrl}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-none border border-white/[0.14] bg-black px-2.5 text-xs font-medium text-zinc-200 hover:border-white/35 hover:text-white whitespace-nowrap"
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedUrl ? 'Đã sao chép' : 'URL'}</span>
                    </button>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center rounded-none border border-white/[0.14] bg-black" role="group" aria-label="Chất lượng luồng phát">
                        {DEMO_QUALITIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setQuality(q)}
                            className={`min-h-[44px] rounded-none px-2 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                              quality === q
                                ? 'bg-white text-black'
                                : 'text-zinc-400 hover:text-white'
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
                        className="min-h-[44px] rounded-none border border-white/[0.14] bg-black px-2.5 font-mono text-[11px] font-medium text-zinc-200 hover:border-white/35 hover:text-white whitespace-nowrap"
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
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/[0.14] bg-black text-zinc-200 transition-colors hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
                  >
                    {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {!false && (
                <div className="h-[2px] w-full overflow-hidden rounded-none bg-white/10" aria-hidden="true">
                  <div
                    className="h-full bg-white transition-all duration-300"
                    style={{width: `${progressPct}%`}}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Info + actions */}
          {!isFullscreen && <div className="min-w-0 space-y-3">
            <div className="space-y-1">
              <p className="text-sm leading-relaxed text-zinc-300">{item.description}</p>
              <p className="font-mono text-[11px] text-zinc-400">
                {`${item.year} · ${item.hlsTag}`}
              </p>
            </div>

            <div className="grid min-w-0 grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onToggleSave(item.id)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-none border border-white/[0.16] bg-black px-3 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-white text-white' : 'text-zinc-300'}`} />
                <span>{isSaved ? 'Đã lưu' : 'Lưu video'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenShare}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-none border border-white/[0.16] bg-black px-3 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
              >
                <Share2 className="h-4 w-4" />
                <span>Chia sẻ</span>
              </button>
            </div>
          </div>}

          {/* Up Next (strictly single-column mobile portrait list) */}
          {!isFullscreen && upNext.length > 0 && (
            <div className="space-y-3 border-t border-white/[0.1] pt-4">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Tiếp theo
              </h3>
              <div className="grid grid-cols-1 gap-2.5">
                {upNext.map((nextItem) => (
                  <button
                    key={nextItem.id}
                    type="button"
                    onClick={() => onSelectVideo(nextItem)}
                    className="vercel-card flex items-center gap-3 rounded-none border border-white/[0.1] p-2 text-left transition-colors hover:border-white/35"
                  >
                    <UpNextThumb item={nextItem} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{nextItem.title}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-400 tabular-nums truncate">
                        {`${nextItem.categoryLabel} · ${formatDuration(nextItem.durationSec)}`}
                      </p>
                      {nextItem.approvalStatus === 'pending' && (
                        <p className="mt-0.5 text-xs font-semibold text-amber-200">Chờ Admin duyệt</p>
                      )}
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
      <div className="flex h-16 w-11 shrink-0 items-center justify-center overflow-hidden rounded-none border border-white/[0.1] bg-black">
        <img
          src={resolveAppUrl(item.thumbnail)}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div className="flex h-16 w-11 shrink-0 items-center justify-center overflow-hidden rounded-none border border-white/[0.1] bg-black">
      <span className="font-mono text-[10px] text-zinc-400">
        VIDEO
      </span>
    </div>
  );
}
