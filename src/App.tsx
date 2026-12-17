import {ChangeEvent, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bookmark,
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
import {DragShareFloat} from './components/DragShareFloat';
import {HeroCarousel} from './components/HeroCarousel';
import {LiveChannelCard} from './components/LiveChannelCard';
import {MediaCard} from './components/MediaCard';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {
  SAMPLE_COMPLIANT_JSON_CATALOG,
  parseCompliantJsonCatalog,
} from './utils/jsonCatalogParser';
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

type NavTab = 'discover' | 'live' | 'categories' | 'saved';

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const CUSTOM_CATALOG_STORAGE_KEY = 'kinostream_custom_catalog_v1';
const RECENT_STORAGE_KEY = 'kinostream_recent_ids_v1';
const PLAYLIST_ASSET_URL = '/assets/aistudio/playlist_cd52d4d2.m3u';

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
    accentGradient: 'from-rose-950/70 via-[#1e1e22] to-[#161618]',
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

  const [customVodItems, setCustomVodItems] = useState<MediaItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_CATALOG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  });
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
      window.localStorage.setItem(CUSTOM_CATALOG_STORAGE_KEY, JSON.stringify(customVodItems));
    } catch {
      // Ignore storage write errors
    }
  }, [customVodItems]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentIds));
    } catch {
      // Ignore storage write errors
    }
  }, [recentIds]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === CUSTOM_CATALOG_STORAGE_KEY && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue);
          if (Array.isArray(parsed)) {
            setCustomVodItems(parsed);
          }
        } catch {
          // Ignore malformed storage payload
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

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
  }, []);

  const handleImportJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const result = parseCompliantJsonCatalog(text);
      const skippedTotal = result.skippedUnapproved + result.skippedUnsafe + result.skippedInvalid;

      if (result.items.length === 0) {
        setJsonNotice({
          type: 'error',
          message:
            skippedTotal > 0
              ? `Không có mục hợp lệ để nhập từ "${file.name}" (đã bỏ qua ${result.skippedUnapproved} mục chưa duyệt, ${result.skippedUnsafe} mục không phù hợp, ${result.skippedInvalid} mục lỗi).`
              : `Tệp "${file.name}" không chứa mục video nào.`,
        });
      } else {
        setCustomVodItems(result.items);
        setCategory('all');
        setQuery('');
        const skippedNote =
          skippedTotal > 0
            ? ` (bỏ qua ${result.skippedUnapproved + result.skippedUnsafe + result.skippedInvalid} mục không hợp lệ/chưa duyệt)`
            : '';
        setJsonNotice({
          type: 'success',
          message: `Đã nhập ${result.items.length} video hợp lệ từ "${file.name}"${skippedNote}.`,
        });
      }
    } catch (err) {
      setJsonNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Không thể đọc tệp JSON đã chọn.',
      });
    } finally {
      event.target.value = '';
    }
  };

  const handleDownloadSampleJson = () => {
    const blob = new Blob([JSON.stringify(SAMPLE_COMPLIANT_JSON_CATALOG, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kinostream-catalog-sample.json';
    link.click();
    URL.revokeObjectURL(url);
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
    () => (customVodItems.length > 0 ? [...customVodItems, ...MEDIA_CATALOG] : MEDIA_CATALOG),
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

  const handleOpenMedia = (item: MediaItem) => {
    setActiveVideo(item);
    setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8));
  };

  const handlePlayChannel = (channel: M3uChannel) => {
    handleOpenMedia(channelToMediaItem(channel));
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
    <div className="min-h-screen bg-[#161618] text-zinc-100 pb-24 lg:pb-12">
      {/* Top Navigation Bar (3-zone contract) */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#161618]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 sm:h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <a
            href="#main-content"
            onClick={(e) => {
              e.preventDefault();
              handleSelectNavTab('discover');
              setQuery('');
            }}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            KinoStream
          </a>

          <nav aria-label="Điều hướng chính" className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => handleSelectNavTab('discover')}
              className={`relative py-1 transition-colors duration-200 whitespace-nowrap shrink-0 ${
                activeTab === 'discover' && category === 'all'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>Khám phá</span>
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 -bottom-1 h-0.5 rounded-none bg-rose-500 transition-transform duration-200 ease-out origin-center ${
                  activeTab === 'discover' && category === 'all' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => handleSelectNavTab('live')}
              className={`relative inline-flex items-center gap-1.5 py-1 transition-colors duration-200 whitespace-nowrap shrink-0 ${
                activeTab === 'live'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>Truyền hình M3U</span>
              {liveChannels.length > 0 && (
                <span className="font-mono text-xs text-rose-400 tabular-nums">
                  {liveChannels.length}
                </span>
              )}
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 -bottom-1 h-0.5 rounded-none bg-rose-500 transition-transform duration-200 ease-out origin-center ${
                  activeTab === 'live' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('discover');
                setCategory('cinema');
              }}
              className={`relative py-1 transition-colors duration-200 whitespace-nowrap shrink-0 ${
                activeTab === 'discover' && category === 'cinema'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>Điện ảnh</span>
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 -bottom-1 h-0.5 rounded-none bg-rose-500 transition-transform duration-200 ease-out origin-center ${
                  activeTab === 'discover' && category === 'cinema' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('discover');
                setCategory('documentary');
              }}
              className={`relative py-1 transition-colors duration-200 whitespace-nowrap shrink-0 ${
                activeTab === 'discover' && category === 'documentary'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>Tài liệu</span>
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 -bottom-1 h-0.5 rounded-none bg-rose-500 transition-transform duration-200 ease-out origin-center ${
                  activeTab === 'discover' && category === 'documentary' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => handleSelectNavTab('saved')}
              className={`relative py-1 transition-colors duration-200 whitespace-nowrap shrink-0 ${
                activeTab === 'saved'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>Đã lưu ({savedIds.length})</span>
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 -bottom-1 h-0.5 rounded-none bg-rose-500 transition-transform duration-200 ease-out origin-center ${
                  activeTab === 'saved' ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/admin.html"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-none border border-white/15 bg-[#1E1E22] px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:bg-[#27272D] hover:text-white whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-4 w-4 text-rose-400" />
              <span>Quản trị</span>
            </a>
            <button
              type="button"
              onClick={handleOpenShareWidget}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-none bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500 whitespace-nowrap shrink-0"
            >
              <QrCode className="h-4 w-4" />
              <span>Mã QR</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-7 lg:px-8">
        <div
          key={activeTab === 'discover' ? `discover-${category}` : activeTab}
          className="space-y-8 animate-tab-enter"
        >
        {activeTab === 'live' ? (
          <>
            {/* Live IPTV M3U Workspace */}
            <section aria-label="Bộ lọc kênh truyền hình M3U" className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    Truyền hình & Luồng phát M3U
                  </h1>
                  <p className="mt-1 text-sm text-zinc-400">
                    Nguồn danh sách phát: <span className="font-mono text-zinc-200">{playlistSourceLabel}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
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
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/10 bg-[#1E1E22] px-4 py-2 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-[#27272D] whitespace-nowrap"
                  >
                    <Upload className="h-4 w-4 text-rose-400" />
                    <span>Nạp tệp M3U</span>
                  </button>

                  <button
                    type="button"
                    aria-expanded={pasteM3uOpen}
                    onClick={() => setPasteM3uOpen((prev) => !prev)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/10 bg-[#1E1E22] px-4 py-2 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-[#27272D] whitespace-nowrap"
                  >
                    <ClipboardPaste className="h-4 w-4 text-zinc-300" />
                    <span>Dán M3U</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={liveHttpsOnly}
                    onClick={() => setLiveHttpsOnly((prev) => !prev)}
                    className={`min-h-[44px] rounded-none border px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                      liveHttpsOnly
                        ? 'border-rose-500/60 bg-rose-600/20 text-rose-200'
                        : 'border-white/10 bg-[#1E1E22] text-zinc-300 hover:bg-[#27272D]'
                    }`}
                  >
                    Chỉ kênh HTTPS
                  </button>
                </div>
              </div>

              {pasteM3uOpen && (
                <div className="rounded-2xl border border-white/10 bg-[#1E1E22] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="m3u-paste-box" className="text-sm font-medium text-zinc-200">
                      Dán nội dung #EXTM3U trực tiếp
                    </label>
                    {playlistSourceLabel !== 'playlist.m3u' && (
                      <button
                        type="button"
                        onClick={loadDefaultPlaylist}
                        className="inline-flex items-center gap-1.5 rounded-none text-xs text-rose-400 hover:text-rose-300 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Khôi phục playlist.m3u</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    id="m3u-paste-box"
                    rows={4}
                    value={pasteM3uText}
                    onChange={(e) => setPasteM3uText(e.target.value)}
                    placeholder={'#EXTM3U\n#EXTINF:-1 group-title="Thể thao",Kênh Demo\nhttps://example.com/live.m3u8'}
                    className="w-full rounded-xl border border-white/10 bg-[#141417] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPasteM3uOpen(false)}
                      className="min-h-[40px] rounded-none border border-white/10 px-4 text-xs font-medium text-zinc-300 hover:bg-white/5"
                    >
                      Đóng
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyPastedM3u}
                      className="min-h-[40px] rounded-none bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Áp dụng danh sách
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 max-w-md">
                  <label htmlFor="live-search" className="sr-only">
                    Tìm kiếm kênh truyền hình hoặc nhóm kênh
                  </label>
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="live-search"
                    type="search"
                    value={liveQuery}
                    onChange={(e) => setLiveQuery(e.target.value)}
                    placeholder="Tìm tên kênh, Red Bull, France 24, iPanda..."
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#1E1E22] pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <span className="font-mono text-xs text-zinc-400 tabular-nums">
                  Hiển thị {visibleLiveChannels.length} / {liveChannels.length} kênh
                </span>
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
                  className={`min-h-[40px] rounded-none px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    liveGroup === 'all'
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'bg-[#1E1E22] text-zinc-300 hover:bg-[#27272D] hover:text-white'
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
                      className={`min-h-[40px] rounded-none px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'bg-[#1E1E22] text-zinc-300 hover:bg-[#27272D] hover:text-white'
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
                <div className="grid grid-cols-2 gap-3 sm:gap-5">
                  {Array.from({length: 8}).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-56 animate-pulse rounded-none border border-white/8 bg-[#1E1E22]"
                    />
                  ))}
                </div>
              ) : liveError ? (
                <div className="flex flex-col items-center justify-center rounded-none border border-white/8 bg-[#1E1E22] px-6 py-14 text-center">
                  <p className="font-display text-base font-semibold text-zinc-100">{liveError}</p>
                  <button
                    type="button"
                    onClick={loadDefaultPlaylist}
                    className="mt-4 min-h-[44px] rounded-none bg-rose-600 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-500"
                  >
                    Tải lại danh sách
                  </button>
                </div>
              ) : visibleLiveChannels.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-none border border-white/8 bg-[#1E1E22] px-6 py-14 text-center">
                  <p className="font-display text-base font-semibold text-zinc-100">
                    Không tìm thấy kênh phù hợp
                  </p>
                  <p className="mt-1.5 max-w-md text-sm text-zinc-400">
                    Thử đổi từ khóa tìm kiếm hoặc chọn lại nhóm Tất cả.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveGroup('all');
                      setLiveQuery('');
                      setLiveHttpsOnly(false);
                    }}
                    className="mt-5 min-h-[44px] rounded-none bg-rose-600 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-500"
                  >
                    Xem tất cả kênh
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:gap-5">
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

            {/* Recently Watched Quick Strip */}
            {activeTab === 'discover' && !query && category === 'all' && recentItems.length > 0 && (
              <section aria-label="Đã xem gần đây" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="inline-flex items-center gap-2 font-display text-sm font-semibold text-zinc-200">
                    <Clock className="h-4 w-4 text-rose-400" aria-hidden="true" />
                    <span>Đã xem gần đây</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setRecentIds([])}
                    className="rounded-none text-xs text-zinc-400 hover:text-zinc-200"
                  >
                    Xóa lịch sử
                  </button>
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {recentItems.map((recent) => (
                    <button
                      key={recent.id}
                      type="button"
                      onClick={() => handleOpenMedia(recent)}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-none border border-white/10 bg-[#1E1E22] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-white/20 hover:bg-[#27272D] whitespace-nowrap shrink-0"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${recent.isLive ? 'bg-rose-500' : 'bg-zinc-400'}`}
                        aria-hidden="true"
                      />
                      <span className="max-w-[180px] truncate">{recent.title}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Workspace Toolbar: Search, JSON Import, Category Filter & Sort */}
            <section aria-label="Bộ lọc và tìm kiếm" className="space-y-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 max-w-md">
                  <label htmlFor="media-search" className="sr-only">
                    Tìm kiếm video, đạo diễn hoặc thể loại
                  </label>
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="media-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm kiếm phim, tài liệu, đạo diễn..."
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#1E1E22] pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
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
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/10 bg-[#1E1E22] px-3.5 py-2 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-[#27272D] whitespace-nowrap"
                  >
                    <Upload className="h-4 w-4 text-rose-400" />
                    <span>Nạp JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadSampleJson}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/10 bg-[#1E1E22] px-3.5 py-2 text-xs sm:text-sm font-medium text-zinc-300 hover:bg-[#27272D] hover:text-white whitespace-nowrap"
                  >
                    <Download className="h-4 w-4 text-zinc-400" />
                    <span>Mẫu JSON</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-zinc-400 shrink-0" aria-hidden="true" />
                    <label htmlFor="sort-select" className="sr-only">
                      Sắp xếp danh sách
                    </label>
                    <select
                      id="sort-select"
                      value={sort}
                      onChange={(e) => setSort(e.target.value as SortMode)}
                      className="min-h-[44px] rounded-xl border border-white/10 bg-[#1E1E22] px-3 py-2 text-sm text-zinc-200 focus:border-rose-500 focus:outline-none"
                    >
                      <option value="featured">Nổi bật nhất</option>
                      <option value="views">Lượt xem cao</option>
                      <option value="duration">Thời lượng dài</option>
                    </select>
                  </div>
                </div>
              </div>

              {(jsonNotice || customVodItems.length > 0) && (
                <div
                  role="status"
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs sm:text-sm ${
                    jsonNotice?.type === 'error'
                      ? 'border-amber-500/30 bg-amber-950/25 text-amber-200'
                      : 'border-emerald-500/25 bg-emerald-950/20 text-zinc-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    <span>
                      {jsonNotice?.message ??
                        `Đang hiển thị ${customVodItems.length} video nhập từ danh mục JSON cục bộ cùng kho mặc định.`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {customVodItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomVodItems([]);
                          setJsonNotice(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-none border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Xóa mục đã nhập</span>
                      </button>
                    )}
                    {jsonNotice && (
                      <button
                        type="button"
                        onClick={() => setJsonNotice(null)}
                        aria-label="Ẩn thông báo"
                        className="rounded-none p-1 text-zinc-400 hover:text-white"
                      >
                        <X className="h-4 w-4" />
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
                      className={`min-h-[40px] rounded-none px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'bg-[#1E1E22] text-zinc-300 hover:bg-[#27272D] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Catalog Grid */}
            <section aria-label="Danh sách nội dung">
              <div className="mb-4 flex items-baseline justify-between gap-4">
                <h2 className="font-display text-xl font-semibold text-white">
                  {activeTab === 'saved'
                    ? 'Danh sách đã lưu'
                    : activeTab === 'categories'
                      ? 'Kho nội dung theo chủ đề'
                      : 'Tuyển chọn phát trực tuyến'}
                </h2>
                <span className="font-mono text-xs text-zinc-400 tabular-nums">
                  {visibleVodItems.length + savedLiveChannels.length} mục
                </span>
              </div>

              {visibleVodItems.length === 0 && savedLiveChannels.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-none border border-white/8 bg-[#1E1E22] px-6 py-14 text-center">
                  <p className="font-display text-base font-semibold text-zinc-100">
                    {activeTab === 'saved'
                      ? 'Chưa có nội dung nào được lưu'
                      : 'Không tìm thấy kết quả phù hợp'}
                  </p>
                  <p className="mt-1.5 max-w-md text-sm text-zinc-400">
                    {activeTab === 'saved'
                      ? 'Nhấn biểu tượng đánh dấu trên bất kỳ video hoặc kênh trực tiếp nào để lưu lại.'
                      : 'Thử đổi từ khóa tìm kiếm hoặc chọn lại danh mục Tất cả.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('discover');
                      setCategory('all');
                      setQuery('');
                    }}
                    className="mt-5 min-h-[44px] rounded-none bg-rose-600 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-500"
                  >
                    Xem tất cả nội dung
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:gap-5">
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

      {/* Mobile Bottom Tab Bar (under 15% sticky height cap) */}
      <nav
        aria-label="Thanh điều hướng di động"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#161618]/95 backdrop-blur-md md:hidden pb-safe"
      >
        <div className="grid h-16 grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => handleSelectNavTab('discover')}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors duration-200 ${
              activeTab === 'discover' ? 'text-rose-400' : 'text-zinc-400'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 h-0.5 w-8 rounded-none bg-rose-500 transition-transform duration-200 ease-out ${
                activeTab === 'discover' ? 'scale-x-100' : 'scale-x-0'
              }`}
            />
            <Compass className={`h-5 w-5 transition-transform duration-200 ease-out ${activeTab === 'discover' ? 'scale-110 -translate-y-0.5' : ''}`} />
            <span className="text-[11px] font-medium whitespace-nowrap">Khám phá</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNavTab('live')}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors duration-200 ${
              activeTab === 'live' ? 'text-rose-400' : 'text-zinc-400'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 h-0.5 w-8 rounded-none bg-rose-500 transition-transform duration-200 ease-out ${
                activeTab === 'live' ? 'scale-x-100' : 'scale-x-0'
              }`}
            />
            <Radio className={`h-5 w-5 transition-transform duration-200 ease-out ${activeTab === 'live' ? 'scale-110 -translate-y-0.5' : ''}`} />
            <span className="text-[11px] font-medium whitespace-nowrap">Trực tiếp</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNavTab('categories')}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors duration-200 ${
              activeTab === 'categories' ? 'text-rose-400' : 'text-zinc-400'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 h-0.5 w-8 rounded-none bg-rose-500 transition-transform duration-200 ease-out ${
                activeTab === 'categories' ? 'scale-x-100' : 'scale-x-0'
              }`}
            />
            <FolderOpen className={`h-5 w-5 transition-transform duration-200 ease-out ${activeTab === 'categories' ? 'scale-110 -translate-y-0.5' : ''}`} />
            <span className="text-[11px] font-medium whitespace-nowrap">Danh mục</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNavTab('saved')}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors duration-200 ${
              activeTab === 'saved' ? 'text-rose-400' : 'text-zinc-400'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 h-0.5 w-8 rounded-none bg-rose-500 transition-transform duration-200 ease-out ${
                activeTab === 'saved' ? 'scale-x-100' : 'scale-x-0'
              }`}
            />
            <Bookmark className={`h-5 w-5 transition-transform duration-200 ease-out ${activeTab === 'saved' ? 'scale-110 -translate-y-0.5' : ''}`} />
            <span className="text-[11px] font-medium tabular-nums whitespace-nowrap">
              Đã lưu ({savedIds.length})
            </span>
          </button>
        </div>
      </nav>

      {/* Floating QR & Share Widget (#drag-share-float) */}
      <DragShareFloat
        activeVideoId={activeVideo?.id}
        isOpen={shareWidgetOpen}
        expandSignal={shareExpandSignal}
        onDismiss={() => setShareWidgetOpen(false)}
      />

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
    </div>
  );
}
