import {ChangeEvent, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  Bookmark,
  Play,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Compass,
  House,
  Menu,
  Clapperboard,
  FolderOpen,
  QrCode,
  Radio,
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
import {LiveChannelCard} from './components/LiveChannelCard';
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
import {
  M3uChannel,
  extractM3uGroups,
  filterM3uChannels,
  parseM3uPlaylist,
} from './utils/m3uParser';
import {resolveAppUrl} from './utils/assetUrl';

type NavTab = 'home' | 'videos' | 'discover' | 'live' | 'player' | 'categories' | 'saved' | 'creators' | 'profile';

type PublicCreator = {id:string;handle:string;display_name:string;bio:string;avatar_url:string|null;verified_at:string|null;is_live:number};
type PublicLiveRoom = {id:string;title:string;description:string;aspect_ratio:string;started_at:string|null;playback_url:string;creator_handle:string;creator_name:string;avatar_url:string|null};
type CreatorConsole = {creator:{id:string;handle:string;verificationStatus:string};room:{id:string;title:string;description:string;status:string;playback_url:string|null;started_at:string|null}|null;providerConfigured:boolean};
type Member = {email:string;displayName:string|null};
type LiveIngest = {roomId:string;provider:string;playbackUrl:string;ingest:{url:string;streamKey:string};providerStatus:string|null};

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const RECENT_STORAGE_KEY = 'kinostream_recent_ids_v1';
const PLAYLIST_ASSET_URL = resolveAppUrl('/assets/aistudio/playlist_cd52d4d2.m3u');

function isValidHttpsPlaybackUrl(value: string | null | undefined): value is string {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function channelToMediaItem(ch: M3uChannel): MediaItem {
  return {
    id: ch.id,
    title: ch.name,
    subtitle: `${ch.groupLabel} · ${ch.protocol}`,
    description: `Kênh phát trực tiếp từ danh sách M3U (${ch.groupLabel} / ${ch.group}).`,
    category: 'sports',
    categoryLabel: ch.groupLabel,
    durationSec: 0,
    views: 0,
    year: 2026,
    resolution: '1080p',
    hlsTag: `${ch.protocol} ${ch.isHttps ? 'HTTPS' : 'HTTP'}`,
    director: ch.group,
    thumbnail: ch.logoUrl,
    accentGradient: 'from-white/[0.06] via-[#09090b] to-black',
    isLive: true,
    streamUrl: ch.streamUrl,
    groupTitle: ch.groupLabel,
  };
}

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
  const [telegramVodItems, setTelegramVodItems] = useState<MediaItem[]>([]);
  const [telegramLiveItems, setTelegramLiveItems] = useState<MediaItem[]>([]);
  // Same-origin by default: the Preview Worker proxies /api/video-catalog and
  // /api/video-sources/:id/playback upstream, so no workers.dev hostname ships
  // in the bundle. Override only for a standalone build against another API.
  const apiBase = (import.meta.env?.VITE_HGXXX_API_BASE || '').replace(/\/$/, '');
  const [jsonNotice, setJsonNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  const [liveChannels, setLiveChannels] = useState<M3uChannel[]>([]);
  const [publicCreators, setPublicCreators] = useState<PublicCreator[]>([]);
  const [publicLiveRooms, setPublicLiveRooms] = useState<PublicLiveRoom[]>([]);
  const [creatorConsole, setCreatorConsole] = useState<CreatorConsole | null>(null);
  const [creatorTitle, setCreatorTitle] = useState('Buổi phát trực tiếp');
  const [creatorDescription, setCreatorDescription] = useState('');
  const [creatorIngest, setCreatorIngest] = useState<LiveIngest | null>(null);
  const [creatorBusy, setCreatorBusy] = useState(false);
  const [creatorMessage, setCreatorMessage] = useState('');
  const [creatorQuery, setCreatorQuery] = useState('');
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveGroup, setLiveGroup] = useState<string>('all');
  const [liveQuery, setLiveQuery] = useState('');
  const [liveHttpsOnly, setLiveHttpsOnly] = useState(false);
  const [playlistSourceLabel, setPlaylistSourceLabel] = useState('playlist.m3u');
  const [pasteM3uOpen, setPasteM3uOpen] = useState(false);
  const [pasteM3uText, setPasteM3uText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const loadDefaultPlaylist = async () => {
    setLiveLoading(true);
    setLiveError(null);
    try {
      const response = await fetch(PLAYLIST_ASSET_URL);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const text = await response.text();
      const parsed = parseM3uPlaylist(text);
      setLiveChannels(parsed);
      setLiveGroup('all');
      setPlaylistSourceLabel('playlist.m3u');
    } catch {
      setLiveError('Không thể tải danh sách kênh M3U mặc định.');
    } finally {
      setLiveLoading(false);
    }
  };

  useEffect(() => {
    loadDefaultPlaylist();
    let cancelled = false;
    Promise.all([
      fetch('/api/public/creators').then((response) => response.ok ? response.json() : {items: []}),
      fetch('/api/public/live-rooms').then((response) => response.ok ? response.json() : {items: []}),
    ]).then(([creatorData, roomData]) => {
      if (cancelled) return;
      setPublicCreators(Array.isArray(creatorData.items) ? creatorData.items : []);
      setPublicLiveRooms(Array.isArray(roomData.items) ? roomData.items : []);
    }).catch(() => {
      if (!cancelled) {
        setPublicCreators([]);
        setPublicLiveRooms([]);
      }
    });
    fetch(apiBase + '/api/video-catalog')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('HGXXX catalog unavailable')))
      .then((payload) => !cancelled && setCustomVodItems((payload.items || []).filter((item: any) => !isLiveMediaRecord(item)).map((item: any): MediaItem => ({
        id: item.id, title: item.title, subtitle: item.category || item.provider,
        description: item.description || '', category: ['cinema','documentary','music','sports','culture'].includes(item.category) ? item.category : 'cinema',
        categoryLabel: item.category || item.provider, durationSec: 0, views: 0, year: 2026, resolution: '1080p',
        hlsTag: item.stream_type || 'Protected stream', director: item.provider, thumbnail: item.thumbnail_url || null,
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
        streamUrl: item.playback_url || undefined, isLive: false,
      }))))
      .catch(() => setTelegramVodItems([]));
    fetch('/api/public/telegram/live')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Telegram live unavailable')))
      .then((payload) => setTelegramLiveItems((payload.items || []).map((item: any): MediaItem => ({
        id: item.id, title: item.title, subtitle: 'Telegram · Live',
        description: 'Live relay từ nguồn Telegram đã được duyệt.',
        category: 'sports', categoryLabel: 'Telegram Live', durationSec: 0, views: 0,
        year: new Date().getFullYear(), resolution: '1080p', hlsTag: item.playback_type || 'HLS',
        director: 'Telegram Live', thumbnail: null, accentGradient: 'from-red-950 via-[#202026] to-black',
        streamUrl: item.playback_url || undefined, isLive: true,
      }))))
      .catch(() => setTelegramLiveItems([]));
    return () => { cancelled = true; };
  }, []);

  const refreshCreatorConsole = async () => {
    try {
      const response = await fetch('/api/creator/me', {credentials:'same-origin'});
      if (!response.ok) { setCreatorConsole(null); return; }
      const data = await response.json() as CreatorConsole;
      setCreatorConsole(data);
    } catch { setCreatorConsole(null); }
  };

  useEffect(() => { void refreshCreatorConsole(); }, []);

  const startCreatorLive = async (roomId?: string) => {
    setCreatorBusy(true); setCreatorMessage('');
    try {
      const response = await fetch('/api/creator/live/start', {method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(roomId ? {roomId} : {title:creatorTitle,description:creatorDescription})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || 'Không thể tạo phiên Live.');
      if (!data.ingest?.url || !data.ingest?.streamKey) throw new Error('Không tìm thấy cấu hình phát.');
      setCreatorIngest(data as LiveIngest);
      setCreatorMessage('Đã tạo cấu hình phát. Nhập RTMPS URL và Stream Key vào OBS hoặc encoder của bạn.');
      await refreshCreatorConsole();
    } catch (error) { setCreatorMessage(error instanceof Error ? error.message : 'Có lỗi khi tạo phiên Live.'); }
    finally { setCreatorBusy(false); }
  };

  const endCreatorLive = async () => {
    if (!creatorConsole?.room?.id) return;
    setCreatorBusy(true); setCreatorMessage('');
    try {
      const response = await fetch('/api/creator/live/end', {method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({roomId:creatorConsole.room.id})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || 'Không thể kết thúc Live.');
      setCreatorIngest(null); setCreatorMessage('Đã kết thúc phiên Live.');
      await refreshCreatorConsole();
    } catch (error) { setCreatorMessage(error instanceof Error ? error.message : 'Có lỗi khi kết thúc Live.'); }
    finally { setCreatorBusy(false); }
  };

  const handleImportJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    event.target.value = '';
    setJsonNotice({type: 'error', message: 'JSON không được nhập và công khai trực tiếp từ trình duyệt. Hãy gửi vào hàng chờ duyệt trong KinoStream Admin.'});
  };

  const handleImportM3uFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseM3uPlaylist(text);
      if (parsed.length === 0) {
        setLiveError('Tệp M3U đã chọn không có luồng phát hợp lệ.');
      } else {
        setLiveError(null);
        setLiveChannels(parsed);
        setLiveGroup('all');
        setLiveQuery('');
        setPlaylistSourceLabel(file.name);
      }
    } catch {
      setLiveError('Không thể đọc tệp M3U đã chọn.');
    } finally {
      event.target.value = '';
    }
  };

  const handleApplyPastedM3u = () => {
    const parsed = parseM3uPlaylist(pasteM3uText);
    if (parsed.length === 0) {
      setLiveError('Nội dung dán vào không có dòng #EXTINF + URL hợp lệ.');
      return;
    }
    setLiveError(null);
    setLiveChannels(parsed);
    setLiveGroup('all');
    setLiveQuery('');
    setPlaylistSourceLabel('Danh sách dán thủ công');
    setPasteM3uOpen(false);
    setPasteM3uText('');
  };

  // The public storefront must only render VOD records supplied by connected, approved sources.
  // Local sample catalog entries and Live relay records are intentionally excluded.
  const fullVodCatalog = useMemo(
    () => [...telegramVodItems, ...customVodItems].filter((item) => !item.isLive && !isLiveMediaRecord(item as unknown as Record<string, unknown>)),
    [telegramVodItems, customVodItems]
  );

  const homePageItems = useMemo(
    () => fullVodCatalog.filter((item) => !item.isLive).slice((homePage - 1) * 15, homePage * 15),
    [fullVodCatalog, homePage]
  );

  const visibleVodItems = useMemo(
    () =>
      filterAndSortMedia(fullVodCatalog.filter((item) => !item.isLive), {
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

  const savedLiveChannels = useMemo(() => {
    if (activeTab !== 'saved') {
      return [];
    }
    const q = query.trim().toLowerCase();
    return liveChannels.filter((ch) => {
      if (!savedIds.includes(ch.id)) {
        return false;
      }
      if (!q) {
        return true;
      }
      return `${ch.name} ${ch.groupLabel} ${ch.group}`.toLowerCase().includes(q);
    });
  }, [activeTab, liveChannels, savedIds, query]);

  const recentItems = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of fullVodCatalog) {
      map.set(item.id, item);
    }
    for (const ch of liveChannels) {
      map.set(ch.id, channelToMediaItem(ch));
    }
    return recentIds
      .map((id) => map.get(id))
      .filter((item): item is MediaItem => Boolean(item && !item.isLive))
      .slice(0, 6);
  }, [recentIds, fullVodCatalog, liveChannels]);

  const upNextItems = useMemo(() => {
    if (!activeVideo) {
      return [];
    }
    if (activeVideo.isLive) {
      const sameGroup = liveChannels
        .filter((ch) => ch.id !== activeVideo.id && ch.group === activeVideo.director)
        .slice(0, 3);
      const pool =
        sameGroup.length > 0
          ? sameGroup
          : liveChannels.filter((ch) => ch.id !== activeVideo.id).slice(0, 3);
      return pool.map(channelToMediaItem);
    }
    return fullVodCatalog.filter((item) => item.id !== activeVideo.id).slice(0, 3);
  }, [activeVideo, liveChannels, fullVodCatalog]);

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
    const telegramItem = [...telegramVodItems, ...telegramLiveItems].find((source) => source.id === item.id);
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
    cancelPlaybackRequest();
    const channel = liveChannels.find((entry) => entry.id === item.id);
    if (item.isLive && channel) {
      openPlayer(channelToMediaItem(channel));
      return;
    }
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

  const handlePlayChannel = (channel: M3uChannel) => {
    openPlayer(channelToMediaItem(channel));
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
          <div className="flex h-12 items-center justify-between gap-3 px-4">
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
                  ['live', 'Trực tiếp', Radio],
                  ['creators', 'Creator', FolderOpen],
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
                      if (item.isLive) {
                        const channel = liveChannels.find((entry) => entry.id === item.id);
                        if (channel) handlePlayChannel(channel);
                      } else {
                        void handleOpenMedia(item);
                      }
                    }}
                    onToggleSave={handleToggleSave}
                    onOpenShare={handleOpenShareWidget}
                  />
                </section>
              ) : (
                <div className="border border-white/[0.14] p-6 text-center text-sm text-zinc-400">Chọn một video để phát.</div>
              )
            ) : activeTab === 'live' ? (
              <>
                {telegramLiveItems.length > 0 && (
                  <section aria-label="Telegram Live" className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-white">Telegram Live</h2>
                      <span className="font-mono text-xs text-zinc-500">{telegramLiveItems.length} phiên</span>
                    </div>
                    <div className="space-y-2">
                      {telegramLiveItems.map((item) => (
                        <button key={item.id} type="button" onClick={() => void handleOpenMedia(item)} className="flex w-full items-center justify-between gap-3 border border-white/[0.14] bg-white/[0.03] p-3 text-left hover:border-white/40">
                          <span className="min-w-0"><span className="block truncate text-sm font-medium text-white">{item.title}</span><span className="text-xs text-zinc-500">Telegram · HLS Live</span></span>
                          <span className="shrink-0 border border-red-500/40 px-2 py-1 text-[10px] uppercase text-red-300">Live</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {/* Live IPTV M3U Workspace */}
                <section aria-label="Creator đang phát trực tiếp" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-white">Creator đang phát</h2>
                    <span className="font-mono text-[11px] text-zinc-400">{visiblePublicLiveRooms.length} phòng</span>
                  </div>
                  {visiblePublicLiveRooms.length === 0 ? (
                    <p className="border border-white/15 p-3 text-xs text-zinc-400">
                      Chưa có phòng Live có URL HTTPS hợp lệ. Phòng thiếu nguồn phát sẽ không được hiển thị như đang trực tiếp.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {visiblePublicLiveRooms.map((room) => {
                        const item: MediaItem = {
                          id: `room-${room.id}`,
                          title: room.title,
                          subtitle: `@ ${room.creator_handle}`,
                          description: room.description,
                          category: 'documentary',
                          categoryLabel: room.creator_name,
                          durationSec: 0,
                          views: 0,
                          year: 2026,
                          resolution: '1080p',
                          hlsTag: 'HLS Live',
                          director: room.creator_handle,
                          thumbnail: room.avatar_url,
                          accentGradient: 'from-rose-950 via-black to-black',
                          isLive: true,
                          streamUrl: room.playback_url,
                          groupTitle: room.creator_name,
                        };
                        return (
                          <article key={room.id} className="overflow-hidden border border-white/15">
                            <button type="button" onClick={() => openPlayer(item)} className="relative block aspect-[6/9] w-full overflow-hidden bg-gradient-to-br from-zinc-800 via-zinc-950 to-black text-left">
                              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-3 text-center">
                                <span className="flex h-16 w-16 items-center justify-center border border-white/25 bg-white/10 text-2xl font-semibold text-white">
                                  {room.creator_name.slice(0, 1).toUpperCase()}
                                </span>
                                <span className="line-clamp-2 text-sm font-semibold text-white">{room.creator_name}</span>
                              </div>
                              {room.avatar_url && (
                                <img src={room.avatar_url} alt={room.creator_name} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} className="absolute inset-0 h-full w-full object-cover" />
                              )}
                              <span className="absolute left-2 top-2 border border-rose-300/40 bg-black/85 px-2 py-1 text-[10px] font-semibold text-rose-200">LIVE · @{room.creator_handle}</span>
                              <span className="absolute inset-0 flex items-center justify-center">
                                <span className="flex h-10 w-10 items-center justify-center bg-white text-black"><Play className="h-4 w-4 fill-current" /></span>
                              </span>
                            </button>
                            <div className="space-y-2 border-t border-white/10 p-3">
                              <h3 className="line-clamp-2 text-sm font-semibold text-white">{room.title}</h3>
                              <p className="line-clamp-2 text-xs text-zinc-400">{room.description}</p>
                              <button type="button" onClick={() => openPlayer(item)} className="min-h-[40px] w-full border border-white bg-white text-xs font-semibold text-black">Xem trực tiếp</button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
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
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".m3u,.m3u8,text/plain"
                      onChange={handleImportM3uFile}
                      className="sr-only"
                      aria-label="Chọn tệp M3U từ thiết bị"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="vercel-card inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-none border border-white/[0.14] px-2.5 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Nạp M3U</span>
                    </button>

                    <button
                      type="button"
                      aria-expanded={pasteM3uOpen}
                      onClick={() => setPasteM3uOpen((prev) => !prev)}
                      className="vercel-card inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-none border border-white/[0.14] px-2.5 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      <span>Dán M3U</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={liveHttpsOnly}
                      onClick={() => setLiveHttpsOnly((prev) => !prev)}
                      className={`min-h-[42px] rounded-none border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        liveHttpsOnly
                          ? 'border-white bg-white text-black'
                          : 'vercel-card border-white/[0.14] text-zinc-200 hover:border-white/40'
                      }`}
                    >
                      HTTPS
                    </button>
                  </div>

                  {pasteM3uOpen && (
                    <div className="vercel-gloss rounded-none border border-white/[0.16] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="m3u-paste-box" className="text-xs font-medium text-zinc-200">
                          Dán nội dung #EXTM3U
                        </label>
                        {playlistSourceLabel !== 'playlist.m3u' && (
                          <button
                            type="button"
                            onClick={loadDefaultPlaylist}
                            className="inline-flex items-center gap-1 rounded-none text-xs text-zinc-300 hover:text-white whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Khôi phục</span>
                          </button>
                        )}
                      </div>
                      <textarea
                        id="m3u-paste-box"
                        rows={4}
                        value={pasteM3uText}
                        onChange={(e) => setPasteM3uText(e.target.value)}
                        placeholder={'#EXTM3U\n#EXTINF:-1 group-title="Thể thao",Kênh Demo\nhttps://example.com/live.m3u8'}
                        className="w-full rounded-none border border-white/[0.14] bg-black p-3 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPasteM3uOpen(false)}
                          className="min-h-[40px] rounded-none border border-white/[0.16] bg-black text-xs font-medium text-zinc-300 hover:text-white"
                        >
                          Đóng
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyPastedM3u}
                          className="min-h-[40px] rounded-none bg-white text-xs font-semibold text-black hover:bg-zinc-200"
                        >
                          Áp dụng
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="relative">
                    <label htmlFor="live-search" className="sr-only">
                      Tìm kiếm kênh truyền hình hoặc nhóm kênh
                    </label>
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <input
                      id="live-search"
                      type="search"
                      value={liveQuery}
                      onChange={(e) => setLiveQuery(e.target.value)}
                      placeholder="Tìm kênh truyền hình, nhóm..."
                      className="min-h-[44px] w-full rounded-none border border-white/[0.14] bg-[#080808] pl-10 pr-4 text-base text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
                    />
                  </div>

                  <div
                    role="tablist"
                    aria-label="Lọc theo nhóm kênh M3U"
                    className="flex items-center gap-1.5 overflow-x-auto pb-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={liveGroup === 'all'}
                      onClick={() => setLiveGroup('all')}
                      className={`min-h-[38px] rounded-none border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        liveGroup === 'all'
                          ? 'border-white bg-white text-black'
                          : 'border-white/[0.14] bg-[#080808] text-zinc-300 hover:border-white/35 hover:text-white'
                      }`}
                    >
                      Tất cả ({liveChannels.length})
                    </button>
                    {liveGroups.map((grp) => {
                      const active = liveGroup === grp.id;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setLiveGroup(grp.id)}
                          className={`min-h-[38px] rounded-none border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'border-white bg-white text-black'
                              : 'border-white/[0.14] bg-[#080808] text-zinc-300 hover:border-white/35 hover:text-white'
                          }`}
                        >
                          {grp.label} ({grp.count})
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section aria-label="Danh sách kênh truyền hình trực tiếp">
                  {liveLoading ? (
                    <div className="grid grid-cols-2 gap-4">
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
                    <div className="grid grid-cols-2 gap-4">
                      {visibleLiveChannels.map((ch) => (
                        <LiveChannelCard
                          key={ch.id}
                          channel={ch}
                          isSaved={savedIds.includes(ch.id)}
                          onPlay={handlePlayChannel}
                          onToggleSave={handleToggleSave}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : activeTab === 'creators' ? (
              <section className="space-y-4">
                <div><p className="text-[10px] font-semibold tracking-[0.2em] text-violet-200">CREATOR DIRECTORY</p><h1 className="mt-1 font-display text-2xl font-bold text-white">Creator</h1><p className="mt-1 text-sm text-zinc-400">Hồ sơ đã xác minh và trạng thái phát trực tiếp.</p></div>
                <input aria-label="Tìm creator" value={creatorQuery} onChange={(e)=>setCreatorQuery(e.target.value)} placeholder="Tìm creator..." className="min-h-[44px] w-full border border-white/15 bg-[#080808] px-3 text-base text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"/>
                {creatorConsole && <section className="space-y-3 border border-violet-300/30 bg-violet-300/[0.04] p-3" aria-label="Creator Live Studio">
                  <div className="flex items-center justify-between gap-2"><div><p className="text-[10px] tracking-widest text-violet-200">CREATOR LIVE STUDIO</p><h2 className="mt-1 text-sm font-semibold text-white">@{creatorConsole.creator.handle}</h2></div><span className={`border px-2 py-1 text-[10px] ${creatorConsole.room?.status==='live'?'border-rose-400/40 text-rose-200':'border-white/15 text-zinc-300'}`}>{creatorConsole.room?.status==='live'?'ĐANG LIVE':creatorConsole.room?'CHỜ TÍN HIỆU':'OFFLINE'}</span></div>
                  {!creatorConsole.providerConfigured && <p className="text-xs text-amber-200">Cloudflare Stream chưa được cấu hình secrets trên Worker Preview.</p>}
                  {!creatorConsole.room && <div className="space-y-2"><input value={creatorTitle} onChange={e=>setCreatorTitle(e.target.value)} maxLength={100} placeholder="Tiêu đề buổi Live" className="min-h-[42px] w-full border border-white/15 bg-black px-3 text-sm text-white"/><textarea value={creatorDescription} onChange={e=>setCreatorDescription(e.target.value)} maxLength={500} placeholder="Mô tả (không bắt buộc)" className="min-h-[70px] w-full border border-white/15 bg-black p-3 text-sm text-white"/><button type="button" disabled={creatorBusy||!creatorConsole.providerConfigured} onClick={() => void startCreatorLive()} className="min-h-[44px] w-full border border-white bg-white px-3 text-xs font-semibold text-black disabled:opacity-40">{creatorBusy?'ĐANG XỬ LÝ…':'TẠO PHIÊN LIVE'}</button></div>}
                  {creatorConsole.room && <div className="space-y-2"><p className="text-xs text-zinc-300">{creatorConsole.room.title}</p>{creatorIngest?.roomId !== creatorConsole.room.id && (
                    <button type="button" disabled={creatorBusy || !creatorConsole.providerConfigured} onClick={() => { if (creatorConsole.room) void startCreatorLive(creatorConsole.room.id); }} className="min-h-[44px] w-full border border-white/20 px-2 text-xs text-white disabled:opacity-40">Lấy URL và Stream Key</button>
                  )}<div className="flex gap-2"><button type="button" disabled={creatorBusy} onClick={refreshCreatorConsole} className="min-h-[40px] flex-1 border border-white/20 px-2 text-xs text-white">Kiểm tra trạng thái</button><button type="button" disabled={creatorBusy} onClick={endCreatorLive} className="min-h-[40px] flex-1 border border-rose-400/40 px-2 text-xs text-rose-200">Kết thúc Live</button></div></div>}
                  {creatorIngest && (!creatorConsole.room || creatorConsole.room.id === creatorIngest.roomId) && <div className="space-y-2 border-t border-white/10 pt-3"><p className="text-[10px] tracking-wider text-zinc-400">RTMPS INGEST URL</p><p className="break-all text-xs text-white">{creatorIngest.ingest.url}</p><button type="button" onClick={()=>void navigator.clipboard?.writeText(creatorIngest.ingest.url)} className="min-h-[36px] w-full border border-white/15 text-xs text-white">Sao chép URL</button><p className="text-[10px] tracking-wider text-zinc-400">STREAM KEY · GIỮ BÍ MẬT</p><p className="break-all text-xs text-white">{creatorIngest.ingest.streamKey}</p><button type="button" onClick={()=>void navigator.clipboard?.writeText(creatorIngest.ingest.streamKey)} className="min-h-[36px] w-full border border-white/15 text-xs text-white">Sao chép Stream Key</button></div>}
                  {creatorMessage && <p role="status" className="text-xs text-zinc-300">{creatorMessage}</p>}
                </section>}

                {publicCreators.filter((creator)=>`${creator.display_name} ${creator.handle} ${creator.bio}`.toLowerCase().includes(creatorQuery.trim().toLowerCase())).length===0 ? <p className="border border-white/15 p-4 text-sm text-zinc-400">Chưa có Creator đã xác minh phù hợp.</p> : publicCreators.filter((creator)=>`${creator.display_name} ${creator.handle} ${creator.bio}`.toLowerCase().includes(creatorQuery.trim().toLowerCase())).map((creator)=><article key={creator.id} className="border border-white/15 p-4"><div className="flex items-center gap-3">{creator.avatar_url ? <img src={creator.avatar_url} alt="" className="h-12 w-12 border border-white/20 object-cover"/> : <div className="flex h-12 w-12 items-center justify-center border border-white/20 text-lg font-semibold">{creator.display_name.slice(0,1).toUpperCase()}</div>}<div className="min-w-0 flex-1"><h2 className="truncate font-semibold text-white">{creator.display_name}</h2><p className="text-xs text-zinc-400">@{creator.handle}</p></div><span className={`border px-2 py-1 text-[10px] ${creator.is_live ? 'border-rose-400/40 text-rose-200' : 'border-white/15 text-zinc-400'}`}>{creator.is_live ? 'ĐANG LIVE' : 'OFFLINE'}</span></div><p className="mt-3 text-xs leading-5 text-zinc-400">{creator.bio || 'Creator VITAMIN.LIVE'}</p></article>)}
              </section>
            ) : activeTab === 'home' ? (
              <section aria-label="Trang chủ video" className="space-y-5">
                <div className="space-y-1">
                  <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">VITAMIN.LIVE</p>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-white">Trang chủ</h1>
                  <p className="text-sm text-zinc-400">Video nổi bật và nội dung mới được duyệt.</p>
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
                  <form aria-label="Chuyển trang video" className="space-y-3 border border-white/15 bg-white/[0.025] p-3" onSubmit={(event) => { event.preventDefault(); const page = Number(homePageInput); if (Number.isInteger(page) && page >= 1 && page <= 1000) setHomePage(page); }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-300">Trang {homePage} / 1.000</span>
                      <span className="font-mono text-[10px] text-zinc-500">15 PHIM / TRANG</span>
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
                            className={`h-1.5 w-1.5 rounded-none ${recent.isLive ? 'bg-rose-500' : 'bg-white'}`}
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

                  {(jsonNotice || customVodItems.length > 0) && (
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
                          {jsonNotice?.message ??
                            `Đang hiển thị ${customVodItems.length} video đã duyệt từ HGXXX.`}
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
                <section aria-label="Danh sách nội dung">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-base font-semibold tracking-tight text-white">
                      {activeTab === 'saved'
                        ? 'Danh sách đã lưu'
                        : activeTab === 'categories'
                          ? 'Chủ đề tuyển chọn'
                          : 'Video'}
                    </h2>
                    <span className="font-mono text-xs text-zinc-400 tabular-nums">
                      {visibleVodItems.length + savedLiveChannels.length} mục
                    </span>
                  </div>

                  {visibleVodItems.length === 0 && savedLiveChannels.length === 0 ? (
                    activeTab === 'saved' ? (
                    <div className="vercel-gloss flex flex-col items-center justify-center rounded-none border border-white/[0.14] px-4 py-12 text-center">
                      <p className="font-display text-base font-semibold text-white">
                        {activeTab === 'saved'
                          ? 'Chưa có nội dung nào được lưu'
                          : 'Không tìm thấy kết quả phù hợp'}
                      </p>
                      <p className="mt-1.5 text-sm text-zinc-400">
                        {activeTab === 'saved'
                          ? 'Nhấn biểu tượng lưu trên bất kỳ video hoặc kênh trực tiếp nào.'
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
                    <div className="grid grid-cols-2 gap-4">
                      {visibleVodItems.map((item) => (
                        <MediaCard
                          key={item.id}
                          item={item}
                          isSaved={savedIds.includes(item.id)}
                          onPlay={handleOpenMedia}
                          onToggleSave={handleToggleSave}
                        />
                      ))}
                      {savedLiveChannels.map((ch) => (
                        <LiveChannelCard
                          key={ch.id}
                          channel={ch}
                          isSaved={savedIds.includes(ch.id)}
                          onPlay={handlePlayChannel}
                          onToggleSave={handleToggleSave}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </main>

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
