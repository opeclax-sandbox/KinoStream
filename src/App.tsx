import {ChangeEvent, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bookmark,
  Play,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Compass,
  Download,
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
import {DragShareFloat} from './components/DragShareFloat';
import {HeroCarousel} from './components/HeroCarousel';
import {LiveChannelCard} from './components/LiveChannelCard';
import {MediaCard} from './components/MediaCard';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {
  CATEGORY_OPTIONS,
  MEDIA_CATALOG,
  MediaCategory,
  MediaItem,
  SortMode,
  filterAndSortMedia,
  toggleSavedId,
} from './utils/mediaCatalog';
import {
  M3uChannel,
  extractM3uGroups,
  filterM3uChannels,
  parseM3uPlaylist,
} from './utils/m3uParser';
import {resolveAppUrl} from './utils/assetUrl';
import {SAMPLE_COMPLIANT_JSON_CATALOG} from './utils/jsonCatalogParser';

type NavTab = 'discover' | 'live' | 'player' | 'categories' | 'saved';

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const RECENT_STORAGE_KEY = 'kinostream_recent_ids_v1';
const PLAYLIST_ASSET_URL = resolveAppUrl('/assets/aistudio/playlist_cd52d4d2.m3u');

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
  const [activeTab, setActiveTab] = useState<NavTab>('discover');
  const [category, setCategory] = useState<MediaCategory>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('featured');

  const [customVodItems, setCustomVodItems] = useState<MediaItem[]>([]);
  const apiBase = (import.meta.env?.VITE_HGXXX_API_BASE || 'https://ai-bot-preview.opeclax-ai.workers.dev').replace(/\/$/, '');
  const [jsonNotice, setJsonNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  const [liveChannels, setLiveChannels] = useState<M3uChannel[]>([]);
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
    return ['tokyo-lantern-rain'];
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
    fetch(apiBase + '/api/video-catalog')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('HGXXX catalog unavailable')))
      .then((payload) => setCustomVodItems((payload.items || []).map((item: any): MediaItem => ({
        id: item.id, title: item.title, subtitle: item.category || item.provider,
        description: item.description || '', category: ['cinema','documentary','music','sports','culture'].includes(item.category) ? item.category : 'cinema',
        categoryLabel: item.category || item.provider, durationSec: 0, views: 0, year: 2026, resolution: '1080p',
        hlsTag: item.stream_type || 'Protected stream', director: item.provider, thumbnail: item.thumbnail_url || null,
        accentGradient: 'from-zinc-800 via-[#202026] to-[#161618]', streamUrl: undefined,
      }))))
      .catch(() => setJsonNotice({type: 'error', message: 'Không tải được danh mục đã duyệt từ HGXXX.'}));
  }, []);

  const handleImportJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    event.target.value = '';
    setJsonNotice({type: 'error', message: 'JSON không được nhập và công khai trực tiếp từ trình duyệt. Hãy gửi vào hàng chờ duyệt trong KinoStream Admin.'});
  };

  const handleDownloadSampleJson = () => {
    const blob = new Blob([JSON.stringify(SAMPLE_COMPLIANT_JSON_CATALOG, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = 'kinostream-catalog-sample.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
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

  const fullVodCatalog = useMemo(
    () => [...customVodItems, ...MEDIA_CATALOG],
    [customVodItems]
  );

  const featuredItems = useMemo(
    () => MEDIA_CATALOG.filter((item) => item.featured),
    []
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
      .filter((item): item is MediaItem => Boolean(item))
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

  const handleOpenMedia = async (item: MediaItem) => {
    if (!customVodItems.some((source) => source.id === item.id)) {
      setJsonNotice({type: 'error', message: 'Nguồn chưa được cấp quyền phát từ HGXXX. Hãy gửi nguồn vào hàng chờ kiểm duyệt.'});
      return;
    }
    try {
      const response = await fetch(apiBase + '/api/video-sources/' + encodeURIComponent(item.id) + '/playback');
      const payload = await response.json();
      if (!response.ok || !payload.stream_url) throw new Error(payload.error || 'playback_locked');
      setActiveVideo({...item, streamUrl: payload.stream_url});
      setActiveTab('player');
      setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8));
    } catch {
      setJsonNotice({type: 'error', message: 'HGXXX đang khóa phát: nguồn chưa đủ bằng chứng quyền hợp lệ.'});
    }
  };

  const handlePlayChannel = (channel: M3uChannel) => {
    const item = channelToMediaItem(channel);
    setActiveVideo(item);
    setActiveTab('player');
    setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8));
  };

  const handleClosePlayer = () => {
    setActiveTab('discover');
  };

  const handleToggleSave = (id: string) => {
    setSavedIds((prev) => toggleSavedId(prev, id));
  };

  const handleSelectNavTab = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab === 'discover') {
      setCategory('all');
    }
  };

  return (
    <div className="min-h-dvh w-full bg-black text-[#EDEDED]">
      {/* Strictly Mobile-Portrait Shell (max-w-[420px], 16px rhythm, no PC layout) */}
      <div className="mx-auto min-h-dvh w-full max-w-[420px] border-x border-white/[0.12] bg-black pb-20">
        {/* Compact Sticky Top Bar (48px) */}
        <header className="vercel-bar sticky top-0 z-30 border-b border-white/[0.12]">
          <div className="flex h-12 items-center justify-between gap-3 px-4">
            <a
              href="#main-content"
              onClick={(e) => {
                e.preventDefault();
                handleSelectNavTab('discover');
                setQuery('');
              }}
              className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <svg viewBox="0 0 16 14" className="h-3.5 w-3.5 fill-white" aria-hidden="true">
                <polygon points="8,0 16,14 0,14" />
              </svg>
              <span>KinoStream</span>
            </a>

            <div className="flex items-center gap-2 shrink-0">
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

        <main id="main-content" className="px-4 pt-4">
          <div
            key={activeTab === 'discover' ? `discover-${category}` : activeTab}
            className="space-y-4 animate-tab-enter"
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
                    onSelectVideo={handleOpenMedia}
                    onToggleSave={handleToggleSave}
                    onOpenShare={handleOpenShareWidget}
                  />
                </section>
              ) : (
                <div className="border border-white/[0.14] p-6 text-center text-sm text-zinc-400">Chọn một video để phát.</div>
              )
            ) : activeTab === 'live' ? (
              <>
                {/* Live IPTV M3U Workspace */}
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
            ) : (
              <>
                {activeTab === 'discover' && !query && category === 'all' && (
                  <HeroCarousel
                    items={featuredItems}
                    savedIds={savedIds}
                    onPlay={handleOpenMedia}
                    onToggleSave={handleToggleSave}
                  />
                )}

                {activeTab === 'discover' && !query && category === 'all' && recentItems.length > 0 && (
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

                    <button
                      type="button"
                      onClick={handleDownloadSampleJson}
                      className="vercel-card inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-none border border-white/[0.14] px-2 py-2 text-xs font-medium text-zinc-200 hover:border-white/40 hover:text-white whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Mẫu JSON</span>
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
                            `Đang hiển thị ${customVodItems.length} video nhập cục bộ.`}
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

                  <div
                    role="tablist"
                    aria-label="Lọc theo danh mục"
                    className="flex items-center gap-1.5 overflow-x-auto pb-1"
                  >
                    {CATEGORY_OPTIONS.map((opt) => {
                      const active = category === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setCategory(opt.id)}
                          className={`min-h-[38px] rounded-none border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'border-white bg-white text-black'
                              : 'border-white/[0.14] bg-[#080808] text-zinc-300 hover:border-white/35 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 2-Column 6:9 Portrait Grid */}
                <section aria-label="Danh sách nội dung">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-base font-semibold tracking-tight text-white">
                      {activeTab === 'saved'
                        ? 'Danh sách đã lưu'
                        : activeTab === 'categories'
                          ? 'Chủ đề tuyển chọn'
                          : 'Tuyển chọn'}
                    </h2>
                    <span className="font-mono text-xs text-zinc-400 tabular-nums">
                      {visibleVodItems.length + savedLiveChannels.length} mục
                    </span>
                  </div>

                  {visibleVodItems.length === 0 && savedLiveChannels.length === 0 ? (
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
                          setActiveTab('discover');
                          setCategory('all');
                          setQuery('');
                        }}
                        className="mt-4 min-h-[42px] rounded-none bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
                      >
                        Xem tất cả nội dung
                      </button>
                    </div>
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

        {/* Persistent Bottom Mobile Tab Bar (Locked to 420px portrait shell across all screen widths) */}
        <nav
          aria-label="Thanh điều hướng di động"
          className="vercel-bar fixed bottom-0 left-1/2 z-30 w-full max-w-[420px] -translate-x-1/2 border-x border-t border-white/[0.12] pb-safe"
        >
          <div className="grid h-14 grid-cols-5 items-center">
            <button
              type="button"
              onClick={() => handleSelectNavTab('discover')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${
                activeTab === 'discover' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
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
              onClick={() => handleSelectNavTab('live')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${
                activeTab === 'live' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-[2px] w-8 rounded-none bg-white transition-transform duration-200 ease-out ${
                  activeTab === 'live' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              <Radio className="h-4 w-4" />
              <span className="text-[11px] font-medium whitespace-nowrap">Trực tiếp</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectNavTab('player')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${activeTab === 'player' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
            >
              <span aria-hidden="true" className={`absolute top-0 h-[2px] w-8 bg-white transition-transform duration-200 ${activeTab === 'player' ? 'scale-x-100' : 'scale-x-0'}`} />
              <Play className="h-4 w-4" />
              <span className="text-[11px] font-medium whitespace-nowrap">Phát video</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectNavTab('categories')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${
                activeTab === 'categories' ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-[2px] w-8 rounded-none bg-white transition-transform duration-200 ease-out ${
                  activeTab === 'categories' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              <FolderOpen className="h-4 w-4" />
              <span className="text-[11px] font-medium whitespace-nowrap">Danh mục</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectNavTab('saved')}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${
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
              <span className="text-[11px] font-medium tabular-nums whitespace-nowrap">
                Đã lưu ({savedIds.length})
              </span>
            </button>
          </div>
        </nav>
      </div>

      {/* Floating QR & Share Widget (#drag-share-float) */}
      <DragShareFloat
        activeVideoId={activeVideo?.id}
        isOpen={shareWidgetOpen}
        expandSignal={shareExpandSignal}
        onDismiss={() => setShareWidgetOpen(false)}
      />

      {/* Vercel Web Analytics */}
      <Analytics />
      {/* Video Player Modal */}
      {activeVideo && (
        <VideoPlayerModal
          item={activeVideo}
          upNext={upNextItems}
          isSaved={savedIds.includes(activeVideo.id)}
          onClose={() => setActiveVideo(null)}
          onSelectVideo={handleOpenMedia}
          onToggleSave={handleToggleSave}
          onOpenShare={handleOpenShareWidget}
        />
      )}

      {/* Vercel Web Analytics */}
      <Analytics />

    </div>
  );
}
