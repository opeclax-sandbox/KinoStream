import {ChangeEvent, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Compass,
  House,
  Menu,
  Clapperboard,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {SpeedInsights} from '@vercel/speed-insights/react';
import {DragShareFloat} from './components/DragShareFloat';
import {MediaCard} from './components/MediaCard';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {DiscoveryCategoryHub} from './components/DiscoveryCategoryHub';
import {
  MediaCategory,
  MediaItem,
  SortMode,
  filterAndSortMedia,
  isLiveMediaRecord,
  toggleSavedId,
} from './utils/mediaCatalog';
import {resolveAppUrl} from './utils/assetUrl';

type NavTab = 'home' | 'videos' | 'discover' | 'player' | 'categories' | 'saved' | 'profile';

type Member = {email:string;displayName:string|null};

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const RECENT_STORAGE_KEY = 'kinostream_recent_ids_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [ageAllowed, setAgeAllowed] = useState(() => { try { return window.localStorage.getItem('vitamin_age_gate_v1') === 'accepted'; } catch { return false; } });
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const ageCheckboxRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const homeButtonRef = useRef<HTMLButtonElement>(null);
  const [account, setAccount] = useState<Member | null | 'loading' | 'error'>('loading');

  useLayoutEffect(() => {
    if (!ageAllowed) {
      previousFocusRef.current ??= document.activeElement instanceof HTMLElement ? document.activeElement : null;
      ageCheckboxRef.current?.focus();
    } else if (previousFocusRef.current) {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous.isConnected && previous !== document.body) previous.focus();
      else homeButtonRef.current?.focus();
    }
  }, [ageAllowed]);

  useEffect(() => {
    if (activeTab !== 'profile') return;
    const controller = new AbortController();
    setAccount('loading');
    async function loadAccount() {
      try {
        const response = await fetch('/api/auth/me', {credentials: 'same-origin', signal: controller.signal});
        if (response.status === 401) {
          if (!controller.signal.aborted) setAccount(null);
          return;
        }
        if (!response.ok) throw new Error('Account unavailable');
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.authenticated === false) setAccount(null);
        else if (data.authenticated === true && typeof data.user?.email === 'string') setAccount(data.user);
        else setAccount('error');
      } catch {
        if (!controller.signal.aborted) setAccount('error');
      }
    }
    void loadAccount();
    return () => controller.abort();
  }, [activeTab]);
  const [category, setCategory] = useState<MediaCategory>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('featured');
  const [homePage, setHomePage] = useState(1);
  const [homePageInput, setHomePageInput] = useState('1');

  const [customVodItems, setCustomVodItems] = useState<MediaItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [telegramVodItems, setTelegramVodItems] = useState<MediaItem[]>([]);
  // Same-origin by default: the Preview Worker proxies /api/video-catalog and
  // /api/video-sources/:id/playback upstream, so no workers.dev hostname ships
  // in the bundle. Override only for a standalone build against another API.
  const apiBase = (import.meta.env?.VITE_HGXXX_API_BASE || '').replace(/\/$/, '');
  const [jsonNotice, setJsonNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((item): item is string => typeof item === 'string');
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  });

  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((item): item is string => typeof item === 'string');
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  });

  const pendingPlayback = useRef<AbortController | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  useEffect(() => () => {
    pendingPlayback.current?.abort();
    pendingPlayback.current = null;
  }, []);

  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const [shareWidgetOpen, setShareWidgetOpen] = useState(true);
  const [shareExpandSignal, setShareExpandSignal] = useState(0);

  const handleOpenShareWidget = () => {
    setShareWidgetOpen(true);
    setShareExpandSignal((prev) => prev + 1);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds));
    } catch {
      // Ignore storage write errors
    }
  }, [savedIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentIds));
    } catch {
      // Ignore storage write errors
    }
  }, [recentIds]);

  useEffect(() => {
    let cancelled = false;
    fetch(apiBase + '/api/video-catalog')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('HGXXX catalog unavailable')))
      .then((payload) => {
        if (cancelled) return;
        setCustomVodItems((payload.items || []).map((item: any): MediaItem => ({
          id: item.id, title: item.title, subtitle: item.category || item.provider,
          description: item.description || '', category: ['cinema','documentary','music','sports','culture'].includes(item.category) ? item.category : 'cinema',
          categoryLabel: item.category || item.provider, durationSec: 0, views: 0, year: 2026, resolution: '1080p',
          hlsTag: item.stream_type || 'Protected stream', director: item.provider,
          thumbnail: [item.thumbnail_url, item.thumbnail, item.poster_url, item.poster, item.cover_url, item.cover, item.image_url, item.image].find((value: unknown) => typeof value === 'string' && value.trim())?.trim() || null,
          accentGradient: 'from-zinc-800 via-[#202026] to-[#161618]', streamUrl: undefined,
          approvalStatus: item.status === 'approved' ? 'approved' : 'pending',
        })));
        setCatalogLoaded(true);
      })
      .catch(() => setJsonNotice({type: 'error', message: 'Không tải được danh mục video từ HGXXX.'}));
      .then((payload) => !cancelled && setCustomVodItems((payload.items || []).filter((item: any) => !isLiveMediaRecord(item)).map((item: any): MediaItem => ({
        id: item.id, title: item.title, subtitle: item.category || item.provider,
        description: item.description || '', category: ['cinema','documentary','music','sports','culture'].includes(item.category) ? item.category : 'cinema',
        categoryLabel: item.category || item.provider, durationSec: 0, views: 0, year: 2026, resolution: '1080p',
        hlsTag: item.stream_type || 'Protected stream', director: item.provider, thumbnail: item.thumbnail_url || item.poster_url || item.cover_url || item.image_url || item.artwork_url || null,
        accentGradient: 'from-zinc-800 via-[#202026] to-[#161618]', streamUrl: undefined,
      }))))
      .catch(() => setJsonNotice({type: 'error', message: 'Không tải được danh mục đã duyệt từ HGXXX.'}));
    fetch('/api/public/telegram/media')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Telegram media unavailable')))
      .then((payload) => setTelegramVodItems((payload.items || []).filter((item: any) => !isLiveMediaRecord(item)).map((item: any): MediaItem => ({
        id: item.id, title: item.title, subtitle: 'Telegram · Video',
        description: item.description || '', category: 'cinema', categoryLabel: 'Telegram',
        durationSec: Number(item.duration_seconds || 0), views: 0, year: new Date().getFullYear(),
        resolution: '1080p', hlsTag: item.playback_type || 'HLS', director: 'Telegram',
        thumbnail: item.thumbnail_url || null, accentGradient: 'from-zinc-800 via-[#202026] to-black',
        streamUrl: item.playback_url || undefined,
      }))))
      .catch(() => setTelegramVodItems([]));
    return () => { cancelled = true; };
  }, []);

  const handleImportJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    event.target.value = '';
    setJsonNotice({type: 'error', message: 'JSON không được nhập và công khai trực tiếp từ trình duyệt. Hãy gửi vào hàng chờ duyệt trong KinoStream Admin.'});
  };

  // The public storefront must only render VOD records supplied by connected, approved sources.
  // Local sample catalog entries and non-video records are intentionally excluded.
  const fullVodCatalog = useMemo(
    () => [...telegramVodItems, ...(catalogLoaded ? customVodItems : MEDIA_CATALOG)],
    [telegramVodItems, customVodItems, catalogLoaded]
    () => [...telegramVodItems, ...customVodItems].filter((item) => !isLiveMediaRecord(item as unknown as Record<string, unknown>)),
    () => [...telegramVodItems, ...customVodItems].filter((item) => !item.isLive),
    [telegramVodItems, customVodItems]
  );

  const homePageItems = useMemo(
    () => fullVodCatalog.slice((homePage - 1) * 15, homePage * 15),
    [fullVodCatalog, homePage]
  );

  const visibleVodItems = useMemo(
    () =>
      filterAndSortMedia(fullVodCatalog, {
        category,
        query,
        sort,
        onlySavedIds: activeTab === 'saved' ? savedIds : undefined,
      }),
    [fullVodCatalog, category, query, sort, activeTab, savedIds]
  );

  const visiblePublicLiveRooms = useMemo(
    () => publicLiveRooms.filter((room) => isValidHttpsPlaybackUrl(room.playback_url)),
    [publicLiveRooms]
  );

  const liveGroups = useMemo(() => extractM3uGroups(liveChannels), [liveChannels]);

  const visibleLiveChannels = useMemo(
    () =>
      filterM3uChannels(liveChannels, {
        group: liveGroup,
        query: liveQuery,
        httpsOnly: liveHttpsOnly,
      }),
    [liveChannels, liveGroup, liveQuery, liveHttpsOnly]
  );

  // Live surfaces are paused on the public site until the VOD experience is stable.
  const savedLiveChannels: M3uChannel[] = useMemo(() => [], []);
  // Live channels are intentionally excluded from the public storefront and saved grid.
  const savedLiveChannels: M3uChannel[] = [];

  // The homepage and Video tab use the complete approved VOD catalog, not only
  // records that happen to have a thumbnail URL. Missing artwork is identified
  // honestly by MediaCard instead of silently hiding the video.
  const homeVideoItems = useMemo(
    () => fullVodCatalog.filter((item) => !item.isLive),
    [fullVodCatalog]
  );

  const recentItems = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of fullVodCatalog) {
      map.set(item.id, item);
    }
    return recentIds
      .map((id) => map.get(id))
      .filter((item): item is MediaItem => Boolean(item))
      .filter((item): item is MediaItem => Boolean(item && !item.isLive))
      .slice(0, 6);
  }, [recentIds, fullVodCatalog]);

  const upNextItems = useMemo(() => {
    if (!activeVideo) {
      return [];
    }
    return fullVodCatalog.filter((item) => item.id !== activeVideo.id).slice(0, 3);
  }, [activeVideo, fullVodCatalog]);

  const cancelPlaybackRequest = () => {
    pendingPlayback.current?.abort();
    pendingPlayback.current = null;
    setPlaybackError(null);
  };

  const openPlayer = (item: MediaItem) => {
    cancelPlaybackRequest();
    setActiveVideo(item);
    setActiveTab('player');
    setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8));
  };

  const handleOpenMedia = async (item: MediaItem) => {
    cancelPlaybackRequest();
    if (item.approvalStatus === 'pending') {
      setPlaybackError('Video đang trong quá trình chờ Admin duyệt.');
      return;
    }
    const telegramItem = [...telegramVodItems, ...telegramLiveItems].find((source) => source.id === item.id);
    const telegramItem = telegramVodItems.find((source) => source.id === item.id);
    if (telegramItem) {
      if (!telegramItem.streamUrl) {
        setJsonNotice({type: 'error', message: 'Telegram chưa cung cấp playback URL hợp lệ.'});
        return;
      }
      setActiveVideo({...telegramItem});
      setActiveTab('player');
      setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8));
      return;
    }
    const channel = liveChannels.find((entry) => entry.id === item.id);
    if (item.isLive && channel) {
      openPlayer(channelToMediaItem(channel));
      return;
    }
    cancelPlaybackRequest();
    if (!customVodItems.some((source) => source.id === item.id)) {
      setPlaybackError('Nguồn chưa được cấp quyền phát từ HGXXX. Hãy gửi nguồn vào hàng chờ kiểm duyệt.');
      return;
    }

    const controller = new AbortController();
    pendingPlayback.current = controller;
    try {
      const response = await fetch(apiBase + '/api/video-sources/' + encodeURIComponent(item.id) + '/playback', {
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok || !payload.stream_url) throw new Error('playback_locked');
      if (pendingPlayback.current === controller) openPlayer({...item, streamUrl: payload.stream_url});
    } catch {
      if (pendingPlayback.current === controller) {
        setPlaybackError('HGXXX không cấp quyền phát cho nguồn này hoặc hiện không thể kết nối.');
      }
    } finally {
      if (pendingPlayback.current === controller) pendingPlayback.current = null;
    }
  };

  const handleClosePlayer = () => {
    handleSelectNavTab('videos');
  };

  const handleToggleSave = (id: string) => {
    setSavedIds((prev) => toggleSavedId(prev, id));
  };

  const handleSelectNavTab = (tab: NavTab) => {
    cancelPlaybackRequest();
    setActiveTab(tab);
    setMenuOpen(false);
    if (tab === 'home' || tab === 'videos' || tab === 'discover') {
      setCategory('all');
      setQuery('');
    }
  };

  return (
    <div className="min-h-dvh w-full bg-black text-[#EDEDED]">
      <div inert={!ageAllowed} className="contents">
      {/* Strictly Mobile-Portrait Shell (max-w-[420px], 16px rhythm, no PC layout) */}
      <div className="mx-auto min-h-dvh w-full max-w-[420px] border-x border-white/[0.12] bg-black pb-4">
        {/* Compact Sticky Top Bar (48px) */}
        <header className="vercel-bar sticky top-0 z-30 border-b border-white/[0.12]">
          <div className="flex h-14 items-center justify-between gap-3 px-4">
            <a
              href="#main-content"
              onClick={(e) => {
                e.preventDefault();
                handleSelectNavTab('home');
                setQuery('');
              }}
              className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <svg viewBox="0 0 16 14" className="h-3.5 w-3.5 fill-white" aria-hidden="true">
                <polygon points="8,0 16,14 0,14" />
              </svg>
              <span>VITAMIN.LIVE</span>
            </a>

            <div className="flex items-center gap-2 shrink-0">
              <button type="button" onClick={() => setMenuOpen((open) => !open)} aria-label={menuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'} aria-expanded={menuOpen} aria-controls="primary-navigation-menu" ref={homeButtonRef} className="inline-flex min-h-[36px] min-w-[40px] items-center justify-center border border-white/[0.18] bg-black text-white hover:border-white/50">
                {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
              <a
                href={resolveAppUrl('/admin.html')}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-none border border-white/[0.16] bg-black px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-white/40 hover:text-white whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-white" />
                <span>Quản trị</span>
              </a>
              <button
                type="button"
                onClick={handleOpenShareWidget}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-none bg-white px-2.5 py-1 text-xs font-semibold text-black transition-colors hover:bg-zinc-200 whitespace-nowrap shrink-0"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>Mã QR</span>
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" className="px-4 pt-5">
        {menuOpen && (
          <div className="fixed inset-0 z-40 mx-auto w-full max-w-[420px]" role="presentation">
            <button type="button" aria-label="Đóng menu" onClick={() => setMenuOpen(false)} className="absolute inset-0 h-full w-full bg-black/75" />
            <nav id="primary-navigation-menu" aria-label="Điều hướng chính" className="vercel-gloss absolute inset-x-0 top-12 border-b border-white/20 p-3 shadow-2xl">
              <div className="mb-3 flex items-center justify-between border-b border-white/10 px-2 pb-3">
                <div><p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">VITAMIN.LIVE</p><p className="mt-1 text-sm font-semibold text-white">Điều hướng</p></div>
                <button type="button" onClick={() => setMenuOpen(false)} aria-label="Đóng menu điều hướng" className="flex h-9 w-9 items-center justify-center border border-white/15 text-zinc-300"><X className="h-4 w-4" /></button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ['home', 'Trang chủ', House],
                  ['videos', 'Video', Clapperboard],
                  ['discover', 'Khám phá', Compass],
                  ['saved', 'Đã lưu', Bookmark],
                  ['profile', 'Hồ sơ', ShieldCheck],
                ] as const).map(([tab, label, Icon]) => (
                  <button key={tab} type="button" onClick={() => handleSelectNavTab(tab)} aria-current={activeTab === tab ? 'page' : undefined} className={`flex min-h-[48px] items-center gap-3 border px-3 text-left text-sm transition-colors ${activeTab === tab ? 'border-white bg-white text-black' : 'border-white/15 bg-black/60 text-zinc-200 hover:border-white/40'}`}>
                    <Icon className="h-4 w-4 shrink-0" /><span>{label}</span>
                  </button>
                ))}
              </div>
              <a href={resolveAppUrl('/admin.html')} className="mt-3 flex min-h-[44px] items-center gap-3 border border-white/15 px-3 text-sm text-zinc-200"><ShieldCheck className="h-4 w-4" />Quản trị video</a>
            </nav>
          </div>
        )}

        <main id="main-content" className="px-4 pt-4">
          <div
            key={activeTab === 'videos' ? `videos-${category}-${query}` : activeTab}
            className={activeTab === 'player' ? 'space-y-4' : 'space-y-4 animate-tab-enter'}
          >
            {activeTab === 'player' ? (
              activeVideo ? (
                <section aria-label="Phát video" className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h1 className="font-display text-xl font-bold text-white">Phát video</h1>
                    <button type="button" onClick={handleClosePlayer} className="min-h-[40px] border border-white/[0.16] px-3 text-xs text-zinc-200">Quay lại</button>
                  </div>
                  <VideoPlayerModal
                    key={activeVideo.id}
                    embedded
                    item={activeVideo}
                    upNext={upNextItems}
                    isSaved={savedIds.includes(activeVideo.id)}
                    onClose={handleClosePlayer}
                    onSelectVideo={(item) => {
                      void handleOpenMedia(item)
                    }}
                    onToggleSave={handleToggleSave}
                    onOpenShare={handleOpenShareWidget}
                  />
                </section>
              ) : (
                <div className="border border-white/[0.14] p-6 text-center text-sm text-zinc-400">Chọn một video để phát.</div>
              )
            ) : activeTab === 'home' ? (
              <section aria-label="Trang chủ video" className="space-y-5">
                <div className="space-y-1">
                  <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">VITAMIN.LIVE</p>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-white">Trang chủ</h1>
                  <p className="text-sm text-zinc-400">Toàn bộ video đã được duyệt, kèm ảnh bìa thật từ nguồn nội dung.</p>
                </div>
                {recentItems.length > 0 && (
                  <section aria-label="Đã xem gần đây" className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-300">Đã xem gần đây</h2>
                      <button type="button" onClick={() => setRecentIds([])} className="text-xs text-zinc-400 hover:text-white">Xóa</button>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {recentItems.map((recent) => (
                        <button key={recent.id} type="button" onClick={() => handleOpenMedia(recent)} className="vercel-card inline-flex min-h-[38px] items-center gap-2 border border-white/[0.14] px-3 py-1.5 text-xs text-zinc-200 whitespace-nowrap shrink-0">
                          <span className="h-1.5 w-1.5 bg-white" aria-hidden="true" />
                          <span className="max-w-[150px] truncate">{recent.title}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {/* Live IPTV M3U Workspace */}
                <section aria-label="Creator đang phát trực tiếp" className="space-y-3">
                  <div className="flex items-center justify-between"><h2 className="font-display text-base font-semibold text-white">Creator đang phát</h2><span className="font-mono text-[11px] text-zinc-400">{publicLiveRooms.length} phòng</span></div>
                  {publicLiveRooms.length===0 ? <p className="border border-white/15 p-3 text-xs text-zinc-400">Chưa có phòng Live được kết nối nguồn phát. Khi Creator có playback URL hợp lệ, phòng sẽ xuất hiện tại đây.</p> : <div data-testid="video-feed-grid" className="grid grid-cols-2 gap-3">{publicLiveRooms.map((room)=>{const item:MediaItem={id:`room-${room.id}`,title:room.title,subtitle:`@ ${room.creator_handle}`,description:room.description,category:'documentary',categoryLabel:room.creator_name,durationSec:0,views:0,year:2026,resolution:'1080p',hlsTag:'HLS Live',director:room.creator_handle,thumbnail:null,accentGradient:'from-rose-950 via-black to-black',isLive:true,streamUrl:room.playback_url,groupTitle:room.creator_name};return <article key={room.id} className="border border-white/15 p-3"><p className="mb-2 border border-rose-400/40 px-2 py-1 text-[10px] text-rose-200">LIVE · @{room.creator_handle}</p><h3 className="line-clamp-2 text-sm font-semibold text-white">{room.title}</h3><p className="mt-1 line-clamp-2 text-xs text-zinc-400">{room.description}</p><button type="button" onClick={()=>openPlayer(item)} className="mt-3 min-h-[40px] w-full border border-white bg-white text-xs font-semibold text-black">Xem trực tiếp</button></article>;})}</div>}
                </section>
                {/* Existing licensed M3U live channel workspace */}
                <section aria-label="Bộ lọc kênh truyền hình M3U" className="space-y-4">
                  <div className="space-y-1">
                    <h1 className="font-display text-xl font-bold tracking-tight text-white">
                      Truyền hình M3U
                    </h1>
                    <p className="font-mono text-xs text-zinc-400">
                      Nguồn: <span className="text-zinc-200">{playlistSourceLabel}</span> ·{' '}
                      <span className="tabular-nums">
                        {visibleLiveChannels.length}/{liveChannels.length} kênh
                      </span>
                    </p>
                <section aria-label="Video mới cập nhật" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div><p className="font-mono text-[10px] tracking-[0.16em] text-zinc-500">LATEST VIDEOS</p><h2 className="font-display text-lg font-semibold text-white">Video mới cập nhật</h2><p className="mt-1 text-[11px] text-zinc-500">15 vị trí mỗi trang · 1.000 trang</p></div>
                    <button type="button" onClick={() => handleSelectNavTab('videos')} className="min-h-[38px] border border-white/20 px-3 text-xs font-semibold text-white">Tất cả video</button>
                  </div>
                  <div className="grid grid-cols-2 gap-3" aria-label={`Danh sách phim trang ${homePage}`}>
                    {Array.from({length: 15}, (_, index) => homePageItems[index] || null).map((item, index) => item ? (
                      <MediaCard key={item.id} item={item} isSaved={savedIds.includes(item.id)} onPlay={handleOpenMedia} onToggleSave={handleToggleSave} />
                    ) : (
                      <div key={`empty-${homePage}-${index}`} className="vercel-card flex aspect-[6/9] flex-col items-center justify-center gap-2 border border-white/15 bg-gradient-to-b from-white/[0.05] to-black p-3 text-center">
                        <Clapperboard className="h-6 w-6 text-zinc-500" />
                        <span className="text-xs font-semibold text-zinc-300">Vị trí phim {((homePage - 1) * 15) + index + 1}</span>
                        <span className="text-[10px] leading-4 text-zinc-500">Chưa có video được duyệt</span>
                      </div>
                    ))}
                  </div>
                </section>

                <section aria-label="Danh sách kênh truyền hình trực tiếp">
                  {liveLoading ? (
                    <div className="grid grid-cols-2 gap-3">
                      {Array.from({length: 6}).map((_, idx) => (
                        <div
                          key={idx}
                          className="aspect-[6/9] animate-pulse rounded-none border border-white/[0.1] bg-[#080808]"
                        />
                      ))}
                    </div>
                  ) : liveError ? (
                    <div className="vercel-gloss flex flex-col items-center justify-center rounded-none border border-white/[0.14] px-4 py-12 text-center">
                      <p className="font-display text-base font-semibold text-white">{liveError}</p>
                      <button
                        type="button"
                        onClick={loadDefaultPlaylist}
                        className="mt-4 min-h-[42px] rounded-none bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
                      >
                        Tải lại danh sách
                      </button>
                    </div>
                  ) : visibleLiveChannels.length === 0 ? (
                    <div className="vercel-gloss flex flex-col items-center justify-center rounded-none border border-white/[0.14] px-4 py-12 text-center">
                      <p className="font-display text-base font-semibold text-white">
                        Không tìm thấy kênh phù hợp
                      </p>
                      <p className="mt-1.5 text-sm text-zinc-400">
                        Thử đổi từ khóa hoặc chọn lại nhóm Tất cả.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setLiveGroup('all');
                          setLiveQuery('');
                          setLiveHttpsOnly(false);
                        }}
                        className="mt-4 min-h-[42px] rounded-none bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
                      >
                        Xem tất cả kênh
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {visibleLiveChannels.map((ch) => (
                        <LiveChannelCard
                          key={ch.id}
                          channel={ch}
                          isSaved={savedIds.includes(ch.id)}
                          onPlay={handlePlayChannel}
                          onToggleSave={handleToggleSave}
                        />
                      ))}
                  <form aria-label="Chuyển trang video" className="space-y-3 border border-white/15 bg-white/[0.025] p-3" onSubmit={(event) => { event.preventDefault(); const page = Number(homePageInput); if (Number.isInteger(page) && page >= 1 && page <= 1000) setHomePage(page); }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-300">Trang {homePage} / 1.000</span>
                      <span className="font-mono text-[10px] text-zinc-500">15 PHIM / TRANG</span>
                  {homeVideoItems.length === 0 ? (
                    <div className="border border-white/15 p-5 text-sm text-zinc-400">Chưa có video nào trong danh mục đã được duyệt.</div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {homeVideoItems.map((item) => <MediaCard key={item.id} item={item} isSaved={savedIds.includes(item.id)} onPlay={handleOpenMedia} onToggleSave={handleToggleSave} />)}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={homePage <= 1} onClick={() => { const page = Math.max(1, homePage - 1); setHomePage(page); setHomePageInput(String(page)); }} className="min-h-[42px] border border-white/20 px-3 text-xs text-white disabled:opacity-30">Trước</button>
                      <label className="min-w-0 flex-1">
                        <span className="sr-only">Nhập số trang từ 1 đến 1000</span>
                        <input aria-label="Số trang từ 1 đến 1000" type="number" min="1" max="1000" step="1" required value={homePageInput} onChange={(event) => setHomePageInput(event.target.value)} className="min-h-[42px] w-full border border-white/20 bg-black px-3 text-center font-mono text-sm text-white" />
                      </label>
                      <button type="submit" className="min-h-[42px] border border-white bg-white px-4 text-xs font-semibold text-black">Đi</button>
                      <button type="button" disabled={homePage >= 1000} onClick={() => { const page = Math.min(1000, homePage + 1); setHomePage(page); setHomePageInput(String(page)); }} className="min-h-[42px] border border-white/20 px-3 text-xs text-white disabled:opacity-30">Tiếp</button>
                    </div>
                  </form>
                </section>
                <button type="button" onClick={() => handleSelectNavTab('discover')} className="min-h-[44px] w-full border border-white/20 px-4 text-sm font-semibold text-white">Khám phá danh mục video</button>
              </section>
            ) : activeTab === 'discover' ? (
              <section aria-label="Khám phá video" className="space-y-4">
                <div className="space-y-1"><p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">DISCOVER</p><h1 className="font-display text-2xl font-bold text-white">Khám phá video</h1><p className="text-sm text-zinc-400">Chọn danh mục, thư viện hoặc bộ sưu tập để xem video.</p></div>
                <DiscoveryCategoryHub onSelect={(term) => { setCategory('all'); setQuery(term); setActiveTab('videos'); }} />
                <button type="button" onClick={() => handleSelectNavTab('videos')} className="min-h-[44px] w-full border border-white/20 px-4 text-sm font-semibold text-white">Mở toàn bộ video</button>
              </section>
            ) : activeTab === 'profile' ? (
              <section className="space-y-4">
                <div><p className="text-[10px] font-semibold tracking-[0.2em] text-violet-200">ACCOUNT</p><h1 className="mt-1 font-display text-2xl font-bold text-white">Hồ sơ</h1><p className="mt-1 text-sm text-zinc-400">{account === null ? 'Khách · chưa đăng nhập' : account === 'loading' ? 'Đang tải tài khoản…' : account === 'error' ? 'Không thể tải tài khoản.' : account.displayName || account.email}</p></div>
                {account === null && <p className="border border-white/15 p-4 text-xs text-zinc-400">Chế độ khách. Khu vực tài khoản người xem hiện không khả dụng.</p>}
                {account && typeof account === 'object' && <p className="break-all text-sm text-zinc-300">{account.email}</p>}
                <button type="button" onClick={()=>handleSelectNavTab('saved')} className="flex min-h-[44px] w-full items-center justify-between border border-white/15 px-3 text-sm text-white">Nội dung đã lưu <Bookmark className="h-4 w-4 text-violet-200"/></button>
                <div className="border border-white/15 p-3"><p className="text-sm font-semibold text-white">Riêng tư & thiết bị</p><p className="mt-1 text-xs leading-5 text-zinc-400">Kiểm soát trạng thái online, phiên đăng nhập và nội dung hiển thị trên màn hình chuyển ứng dụng.</p></div>
                <div className="border border-white/15 p-3"><p className="text-sm font-semibold text-white">Gamification</p><p className="mt-1 text-xs leading-5 text-zinc-400">Điểm danh, streak 3–7–30 ngày, supporter badge, fan level và bảng xếp hạng tuần — chưa ghi nhận điểm thật.</p></div>
              </section>
            ) : (
              <>
                {activeTab === 'discover' && !query && category === 'all' && (
                  <HeroCarousel
                    items={catalogLoaded && customVodItems.length > 0 ? customVodItems : featuredItems}
                    savedIds={savedIds}
                    onPlay={handleOpenMedia}
                    onToggleSave={handleToggleSave}
                  />
                )}

                {activeTab === 'discover' && !query && category === 'all' && recentItems.length > 0 && (
                {activeTab === 'videos' && recentItems.length > 0 && (
                  <section aria-label="Đã xem gần đây" className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        <Clock className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                        <span>Gần đây</span>
                      </h2>
                      <button
                        type="button"
                        onClick={() => setRecentIds([])}
                        className="rounded-none text-xs text-zinc-400 hover:text-white"
                      >
                        Xóa
                      </button>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {recentItems.map((recent) => (
                        <button
                          key={recent.id}
                          type="button"
                          onClick={() => handleOpenMedia(recent)}
                          className="vercel-card inline-flex min-h-[38px] items-center gap-2 rounded-none border border-white/[0.14] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/40 hover:text-white whitespace-nowrap shrink-0"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-none bg-white"
                            aria-hidden="true"
                          />
                          <span className="max-w-[150px] truncate">{recent.title}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Search, JSON Import & Filters */}
                <section aria-label="Bộ lọc và tìm kiếm" className="space-y-3">
                  <div className="relative">
                    <label htmlFor="media-search" className="sr-only">
                      Tìm kiếm video, đạo diễn hoặc thể loại
                    </label>
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <input
                      id="media-search"
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Tìm kiếm phim, tài liệu..."
                      className="min-h-[44px] w-full rounded-none border border-white/[0.14] bg-[#080808] pl-10 pr-4 text-base text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      ref={jsonFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportJsonFile}
                      className="sr-only"
                      aria-label="Nhập tệp danh mục JSON hợp lệ"
                    />
                    <button
                      type="button"
                      onClick={() => jsonFileInputRef.current?.click()}
                      className="vercel-card inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-none border border-white/[0.14] px-2 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Nạp JSON</span>
                    </button>

                    <div className="relative flex items-center">
                      <SlidersHorizontal className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                      <label htmlFor="sort-select" className="sr-only">
                        Sắp xếp danh sách
                      </label>
                      <select
                        id="sort-select"
                        value={sort}
                        onChange={(e) => setSort(e.target.value as SortMode)}
                        className="min-h-[42px] w-full rounded-none border border-white/[0.14] bg-[#080808] pl-7 pr-2 text-xs text-white focus:border-white focus:outline-none"
                      >
                        <option value="featured">Nổi bật</option>
                        <option value="views">Lượt xem</option>
                        <option value="duration">Thời lượng</option>
                      </select>
                    </div>
                  </div>

                  {jsonNotice && (
                    <div
                      role="status"
                      className={`vercel-gloss flex items-center justify-between gap-2 rounded-none border px-3 py-2.5 text-xs ${
                        jsonNotice?.type === 'error'
                          ? 'border-amber-500/40 text-amber-200'
                          : 'border-white/[0.18] text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                        <span className="line-clamp-2">
                          {jsonNotice?.message}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {customVodItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomVodItems([]);
                              setJsonNotice(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-none border border-white/[0.16] bg-black px-2 py-1 text-[11px] font-medium text-white hover:border-white/40 whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Xóa</span>
                          </button>
                        )}
                        {jsonNotice && (
                          <button
                            type="button"
                            onClick={() => setJsonNotice(null)}
                            aria-label="Ẩn thông báo"
                            className="rounded-none p-1 text-zinc-400 hover:text-white"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {activeTab === 'categories' && <DiscoveryCategoryHub onSelect={(term) => { setCategory('all'); setQuery(term); setActiveTab('videos'); }} />}
                </section>

                {/* 2-Column 6:9 Portrait Grid */}
                <section aria-label="Danh sách nội dung" data-testid="video-feed">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-base font-semibold tracking-tight text-white">
                      {activeTab === 'saved'
                        ? 'Danh sách đã lưu'
                        : activeTab === 'categories'
                          ? 'Chủ đề tuyển chọn'
                          : 'Video'}
                    </h2>
                    <span className="font-mono text-xs text-zinc-400 tabular-nums">
                      {visibleVodItems.length} mục
                    </span>
                  </div>

                  {visibleVodItems.length === 0 ? (
                    activeTab === 'saved' ? (
                    <div className="vercel-gloss flex flex-col items-center justify-center rounded-none border border-white/[0.14] px-4 py-12 text-center">
                      <p className="font-display text-base font-semibold text-white">
                        {activeTab === 'saved'
                          ? 'Chưa có nội dung nào được lưu'
                          : 'Không tìm thấy kết quả phù hợp'}
                      </p>
                      <p className="mt-1.5 text-sm text-zinc-400">
                        {activeTab === 'saved'
                          ? 'Nhấn biểu tượng lưu trên bất kỳ video nào.'
                          : 'Thử đổi từ khóa tìm kiếm hoặc chọn lại Tất cả.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectNavTab('discover');
                          setQuery('');
                        }}
                        className="mt-4 min-h-[42px] rounded-none bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
                      >
                        Xem tất cả nội dung
                      </button>
                    </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3" aria-label="Các vị trí video đang trống">
                        {Array.from({length: 4}).map((_, index) => (
                          <div key={index} className="vercel-card flex aspect-[6/9] flex-col items-center justify-center gap-2 border border-white/15 bg-gradient-to-b from-white/[0.05] to-black p-3 text-center">
                            <Clapperboard className="h-6 w-6 text-zinc-500" />
                            <span className="text-xs font-semibold text-zinc-300">Ô video {index + 1}</span>
                            <span className="text-[10px] leading-4 text-zinc-500">Chưa có video phù hợp</span>
                          </div>
                        ))}
                      </div>
                    )
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {visibleVodItems.map((item) => (
                        <MediaCard
                          key={item.id}
                          item={item}
                          isSaved={savedIds.includes(item.id)}
                          onPlay={handleOpenMedia}
                          onToggleSave={handleToggleSave}
                        />
                      ))}                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </main>

        {/* Persistent Bottom Mobile Tab Bar (Locked to 420px portrait shell across all screen widths) */}
        <nav
          aria-label="Thanh điều hướng di động"
          className="vercel-bar fixed bottom-0 left-1/2 z-30 w-full max-w-[420px] -translate-x-1/2 border-x border-t border-white/[0.12] pb-safe"
        >
          <div className="grid h-14 grid-cols-4 items-center">
            <button
              type="button"
              ref={homeButtonRef}
              onClick={() => handleSelectNavTab('discover')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${
                activeTab === 'discover' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
          <div className="flex h-14 items-center justify-between overflow-x-auto">
            <button
              type="button"
              ref={homeButtonRef}
              onClick={() => handleSelectNavTab('home')}
              className={`relative min-w-[54px] flex-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${activeTab === 'home' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-[2px] w-8 rounded-none bg-white transition-transform duration-200 ease-out ${
                  activeTab === 'discover' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              <Compass className="h-4 w-4" />
              <span className="text-[11px] font-medium whitespace-nowrap">Khám phá</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectNavTab('player')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${activeTab === 'player' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
            >
              <span aria-hidden="true" className={`absolute top-0 h-[2px] w-8 bg-white transition-transform duration-200 ${activeTab === 'player' ? 'scale-x-100' : 'scale-x-0'}`} />
              <Play className="h-4 w-4" />
              <span className="text-[11px] font-medium whitespace-nowrap">Phát</span>
            </button>
                  activeTab === 'home' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              <House className="h-4 w-4" />
              <span className="text-[10px] font-medium whitespace-nowrap">Trang chủ</span>
            </button>
            <button type="button" onClick={() => handleSelectNavTab('videos')} className={`relative min-w-[54px] flex-1 flex flex-col items-center justify-center gap-0.5 ${activeTab === 'videos' ? 'text-white' : 'text-zinc-500'}`}><span aria-hidden="true" className={`absolute top-0 h-[2px] w-7 bg-white ${activeTab === 'videos' ? 'scale-x-100' : 'scale-x-0'}`} /><Clapperboard className="h-4 w-4" /><span className="text-[10px] font-medium whitespace-nowrap">Video</span></button>
            <button type="button" onClick={() => handleSelectNavTab('discover')} className={`relative min-w-[54px] flex-1 flex flex-col items-center justify-center gap-0.5 ${activeTab === 'discover' ? 'text-white' : 'text-zinc-500'}`}><span aria-hidden="true" className={`absolute top-0 h-[2px] w-7 bg-white ${activeTab === 'discover' ? 'scale-x-100' : 'scale-x-0'}`} /><Compass className="h-4 w-4" /><span className="text-[10px] font-medium whitespace-nowrap">Khám phá</span></button>

            <button
              type="button"
              onClick={() => handleSelectNavTab('saved')}
              className={`relative min-w-[54px] flex-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${
                activeTab === 'saved' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-[2px] w-8 rounded-none bg-white transition-transform duration-200 ease-out ${
                  activeTab === 'saved' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              <Bookmark className="h-4 w-4" />
              <span className="text-[11px] font-medium whitespace-nowrap">Đã lưu</span>
            </button>
            <button type="button" onClick={() => handleSelectNavTab('profile')} className={`relative min-w-[54px] flex-1 flex flex-col items-center justify-center gap-0.5 ${activeTab === 'profile' ? 'text-violet-200' : 'text-zinc-500'}`}>
              <span aria-hidden="true" className={`absolute top-0 h-[2px] w-8 bg-violet-300 ${activeTab === 'profile' ? 'scale-x-100' : 'scale-x-0'}`} />
              <ShieldCheck className="h-4 w-4" /><span className="text-[11px] font-medium">Hồ sơ</span>
            </button>
          </div>
        </nav>
      </div>

      {playbackError && (
        <div className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-[388px] items-center gap-3 border border-amber-500/50 bg-zinc-950 p-3 text-xs text-amber-200">
          <p role="alert" className="flex-1">{playbackError}</p>
          <button type="button" onClick={() => setPlaybackError(null)} aria-label="Đóng thông báo phát video" className="flex min-h-[40px] min-w-[40px] items-center justify-center">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Floating QR & Share Widget (#drag-share-float) */}
      <DragShareFloat
        activeVideoId={activeVideo?.id}
        isOpen={shareWidgetOpen}
        expandSignal={shareExpandSignal}
        onDismiss={() => setShareWidgetOpen(false)}
      />

      </div>

      {!ageAllowed && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 px-5 backdrop-blur-xl"><section role="dialog" aria-modal="true" aria-labelledby="vitamin-age-title" className="w-full max-w-[380px] border border-violet-300/40 bg-[#100b1c] p-5"><p className="text-[10px] font-semibold tracking-[0.22em] text-violet-200">VITAMIN.LIVE · AGE GATE</p><h2 id="vitamin-age-title" className="mt-3 font-display text-2xl font-bold text-white">Chỉ dành cho người trưởng thành</h2><p className="mt-2 text-sm leading-6 text-zinc-300">Nền tảng dành cho người từ đủ 18 tuổi. Nội dung nhạy cảm phải được ẩn cho đến khi có quy trình xác minh phù hợp tại thị trường triển khai.</p><label className="mt-4 flex items-start gap-3 border border-white/15 p-3 text-xs leading-5 text-zinc-200"><input ref={ageCheckboxRef} type="checkbox" checked={ageConfirmed} onChange={e=>setAgeConfirmed(e.target.checked)} className="mt-1 h-4 w-4 accent-violet-400"/>Tôi xác nhận mình đã đủ 18 tuổi.</label><button type="button" disabled={!ageConfirmed} onClick={()=>{try{window.localStorage.setItem('vitamin_age_gate_v1','accepted');}catch{}setAgeAllowed(true);}} className="mt-4 min-h-[46px] w-full bg-violet-300 px-4 text-sm font-bold text-black disabled:opacity-40">XÁC NHẬN VÀ TIẾP TỤC</button><p className="mt-3 text-[10px] leading-4 text-zinc-500">Tự xác nhận không thay thế xác minh tuổi/danh tính thực tế hoặc yêu cầu pháp lý.</p></section></div>}
      {/* Vercel Web Analytics */}
      <Analytics />
      {/* Vercel Speed Insights */}
      <SpeedInsights />

    </div>
  );
}
