import {useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent} from 'react';
import {Bookmark, CheckCircle2, Clapperboard, Compass, House, Menu, Search, ShieldCheck, X} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {SpeedInsights} from '@vercel/speed-insights/react';
import {DragShareFloat} from './components/DragShareFloat';
import {MediaCard} from './components/MediaCard';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {DiscoveryCategoryHub} from './components/DiscoveryCategoryHub';
import {resolveAppUrl} from './utils/assetUrl';
import {CATEGORY_OPTIONS, MediaCategory, MediaItem, SortMode, filterAndSortMedia, isLiveMediaRecord, normalizePlaybackSources, toggleSavedId} from './utils/mediaCatalog';

type NavTab = 'home' | 'videos' | 'discover' | 'saved' | 'profile' | 'player';
type Member = {email: string; displayName?: string | null};
type CatalogRecord = Record<string, unknown> & {id?: string; title?: string};

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const RECENT_STORAGE_KEY = 'kinostream_recent_ids_v1';
const isHttpsUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try { const url = new URL(value); return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password; } catch { return false; }
};

function toMediaItem(item: CatalogRecord): MediaItem | null {
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!id || !title || isLiveMediaRecord(item)) return null;
  const category = ['cinema', 'documentary', 'music', 'sports', 'culture'].includes(String(item.category))
    ? item.category as Exclude<MediaCategory, 'all'> : 'cinema';
  const poster = [item.thumbnail_url, item.thumbnail, item.poster_url, item.poster, item.cover_url, item.cover, item.image_url, item.image, item.artwork_url]
    .find((value): value is string => typeof value === 'string' && isHttpsUrl(value));
  return {
    id, title,
    subtitle: String(item.subtitle || item.category || item.provider || ''),
    description: String(item.description || ''),
    category,
    categoryLabel: String(item.category_label || item.category || item.provider || 'Video'),
    durationSec: Number.isFinite(Number(item.duration_seconds)) ? Number(item.duration_seconds) : 0,
    views: Number.isFinite(Number(item.views)) ? Number(item.views) : 0,
    year: Number.isFinite(Number(item.year)) ? Number(item.year) : new Date().getFullYear(),
    resolution: item.resolution === '480p' || item.resolution === '720p' ? item.resolution : '1080p',
    hlsTag: String(item.stream_type || item.playback_type || 'Protected VOD'),
    director: String(item.provider || item.director || ''),
    thumbnail: poster || null,
    accentGradient: 'from-zinc-800 via-[#202026] to-[#161618]',
    approvalStatus: item.status === 'approved' ? 'approved' : 'pending',
  };
}

function readIds(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch { return []; }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [adminMenuUnlocked, setAdminMenuUnlocked] = useState(false);
  const [adminPasswordOpen, setAdminPasswordOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminLoginError, setAdminLoginError] = useState('');
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const hiddenTapRef = useRef<{count: number; lastAt: number}>({count: 0, lastAt: 0});
  const [ageAllowed, setAgeAllowed] = useState(() => {
    try { return window.localStorage.getItem('vitamin_age_gate_v1') === 'accepted'; } catch { return false; }
  });
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [category, setCategory] = useState<MediaCategory>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('featured');
  const [catalog, setCatalog] = useState<MediaItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [heroItemId, setHeroItemId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>(() => readIds(SAVED_STORAGE_KEY));
  const [recentIds, setRecentIds] = useState<string[]>(() => readIds(RECENT_STORAGE_KEY));
  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const [playbackError, setPlaybackError] = useState('');
  const [account, setAccount] = useState<Member | null | 'loading' | 'error'>('loading');
  const [shareOpen, setShareOpen] = useState(true);
  const [shareSignal, setShareSignal] = useState(0);
  const playbackController = useRef<AbortController | null>(null);
  const ageCheckboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const loadCatalog = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const pageSize = 200;
        const allRecords: CatalogRecord[] = [];
        let offset = 0;
        let total = Number.POSITIVE_INFINITY;
        while (offset < total) {
          const response = await fetch('/api/video-catalog?limit=' + pageSize + '&offset=' + offset, {
            headers: {accept: 'application/json'},
            cache: 'no-store',
          });
          if (!response.ok) throw new Error('catalog_unavailable');
          const payload = await response.json() as {items?: CatalogRecord[]; total?: number; has_more?: boolean};
          if (cancelled) return;
          const page = Array.isArray(payload.items) ? payload.items : [];
          allRecords.push(...page);
          total = Number.isFinite(Number(payload.total)) ? Number(payload.total) : allRecords.length;
          if (payload.has_more === false || offset + pageSize >= total) break;
          offset += pageSize;
        }
        if (cancelled) return;
        const items = allRecords.map(toMediaItem).filter((item): item is MediaItem => Boolean(item));
        setCatalog(items);
        setCatalogLoaded(true);
        setCatalogError('');
      } catch {
        if (!cancelled) {
          // Keep the last verified catalog visible during a temporary refresh failure.
          setCatalogLoaded(true);
          setCatalogError('Không thể làm mới danh mục video đã được xác minh.');
        }
      } finally {
        inFlight = false;
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void loadCatalog();
    };
    void loadCatalog();
    const refreshTimer = window.setInterval(refreshWhenVisible, 10000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds)); } catch { /* storage unavailable */ }
  }, [savedIds]);
  useEffect(() => {
    try { window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentIds)); } catch { /* storage unavailable */ }
  }, [recentIds]);

  useEffect(() => {
    if (activeTab !== 'profile') return;
    const controller = new AbortController();
    setAccount('loading');
    fetch('/api/auth/me', {credentials: 'same-origin', signal: controller.signal})
      .then(async (response) => {
        if (response.status === 401) return null;
        if (!response.ok) throw new Error('account_unavailable');
        const payload = await response.json();
        return payload.authenticated === true && typeof payload.user?.email === 'string' ? payload.user as Member : null;
      })
      .then((value) => { if (!controller.signal.aborted) setAccount(value); })
      .catch(() => { if (!controller.signal.aborted) setAccount('error'); });
    return () => controller.abort();
  }, [activeTab]);

  useEffect(() => () => playbackController.current?.abort(), []);

  const visibleItems = useMemo(() => filterAndSortMedia(catalog, {
    category, query, sort, onlySavedIds: activeTab === 'saved' ? savedIds : undefined,
  }), [catalog, category, query, sort, activeTab, savedIds]);
  const recentItems = useMemo(() => recentIds.map((id) => catalog.find((item) => item.id === id)).filter((item): item is MediaItem => Boolean(item)).slice(0, 6), [recentIds, catalog]);
  const heroItems = useMemo(() => catalog.filter((item) => item.approvalStatus === 'approved' && Boolean(item.thumbnail)), [catalog]);
  const heroItem = heroItems.find((item) => item.id === heroItemId) ?? null;

  useEffect(() => {
    if (heroItems.length === 0) { setHeroItemId(null); return; }
    setHeroItemId((current) => heroItems.some((item) => item.id === current) ? current : heroItems[Math.floor(Math.random() * heroItems.length)]!.id);
  }, [heroItems]);

  useEffect(() => {
    if (activeTab !== 'home' || heroItems.length < 2) return;
    const rotate = window.setInterval(() => {
      setHeroItemId((current) => {
        const choices = heroItems.filter((item) => item.id !== current);
        return choices[Math.floor(Math.random() * choices.length)]?.id ?? current;
      });
    }, 5000);
    return () => window.clearInterval(rotate);
  }, [activeTab, heroItems]);
  const upNext = useMemo(() => activeVideo ? catalog.filter((item) => item.id !== activeVideo.id).slice(0, 5) : [], [catalog, activeVideo]);

  const handleHiddenAdminTap = (event: MouseEvent<HTMLDivElement>) => {
    if (!ageAllowed) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, video, [role="dialog"], [data-no-admin-trigger]')) return;
    const now = Date.now();
    const previous = hiddenTapRef.current;
    const count = now - previous.lastAt <= 1200 ? previous.count + 1 : 1;
    hiddenTapRef.current = {count, lastAt: now};
    if (count >= 3) {
      hiddenTapRef.current = {count: 0, lastAt: 0};
      setAdminMenuUnlocked(true);
      setMenuOpen(true);
    }
  };

  const submitAdminPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (adminLoginLoading) return;
    setAdminLoginLoading(true);
    setAdminLoginError('');
    try {
      const response = await fetch('/api/session/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'content-type': 'application/json', accept: 'application/json'},
        cache: 'no-store',
        body: JSON.stringify({password: adminPassword}),
      });
      if (!response.ok) {
        setAdminLoginError(response.status === 401 ? 'Mật khẩu quản trị không chính xác.' : 'Không thể xác thực quản trị. Hãy thử lại.');
        return;
      }
      setAdminPassword('');
      window.location.assign('/admin.html');
    } catch {
      setAdminLoginError('Không thể kết nối máy chủ xác thực quản trị.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const selectTab = (tab: NavTab) => {
    playbackController.current?.abort();
    playbackController.current = null;
    setPlaybackError('');
    setActiveTab(tab);
    setMenuOpen(false);
    if (tab === 'home' || tab === 'videos' || tab === 'discover') {
      setCategory('all');
      setQuery('');
    }
  };

  const openVideo = async (item: MediaItem) => {
    if (item.approvalStatus !== 'approved' || !catalog.some((record) => record.id === item.id)) {
      setPlaybackError('Video chưa đáp ứng điều kiện công khai và phát.');
      return;
    }
    playbackController.current?.abort();
    const controller = new AbortController();
    playbackController.current = controller;
    setPlaybackError('');
    try {
      const response = await fetch('/api/video-sources/' + encodeURIComponent(item.id) + '/playback', {
        method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
        headers: {accept: 'application/json'},
      });
      const payload = await response.json();
      if (!response.ok) throw new Error('playback_unavailable');
      if (playbackController.current !== controller) return;
      const playbackSources = normalizePlaybackSources(payload.stream_url, payload.sources);
      const primaryStreamUrl = playbackSources[0]?.url;
      if (!primaryStreamUrl) throw new Error('playback_unavailable');
      setActiveVideo({...item, streamUrl: primaryStreamUrl, streamSources: playbackSources});
      setActiveTab('player');
      setRecentIds((previous) => [item.id, ...previous.filter((id) => id !== item.id)].slice(0, 30));
    } catch {
      if (!controller.signal.aborted && playbackController.current === controller) {
        setPlaybackError('Nguồn video, quyền phân phối hoặc xác minh an toàn chưa hợp lệ; không thể phát video này.');
      }
    } finally {
      if (playbackController.current === controller) playbackController.current = null;
    }
  };

  const toggleSave = (id: string) => setSavedIds((previous) => toggleSavedId(previous, id));
  const openShare = () => { setShareOpen(true); setShareSignal((value) => value + 1); };

  return (
    <div onClick={handleHiddenAdminTap} className="min-h-dvh w-full bg-black text-[#EDEDED]">
      <div inert={!ageAllowed} className="contents">
        <div className="mx-auto min-h-dvh w-full max-w-[420px] border-x border-white/[0.12] bg-black pb-6">
          <header className="vercel-bar sticky top-0 z-40 border-b border-white/[0.12]">
            <div className="flex h-12 items-center justify-between gap-3 px-4">
              <button type="button" onClick={() => selectTab('home')} className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-white">
                <svg viewBox="0 0 16 14" className="h-3.5 w-3.5 fill-white" aria-hidden="true"><polygon points="8,0 16,14 0,14" /></svg>
                VITAMIN.LIVE
              </button>
              <button type="button" aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'} aria-expanded={menuOpen} aria-controls="mobile-navigation-menu" onClick={() => setMenuOpen((open) => !open)} className="inline-flex h-9 w-9 items-center justify-center border border-white/[0.18] bg-white/[0.04] text-white transition-colors hover:bg-white/[0.09]">
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
            {menuOpen && (
              <>
                <button type="button" aria-label="Đóng menu điều hướng" onClick={() => setMenuOpen(false)} className="fixed inset-0 top-12 z-40 bg-black/55" />
                <nav id="mobile-navigation-menu" aria-label="Điều hướng chính" className="absolute right-3 top-[calc(100%+8px)] z-50 w-[min(280px,calc(100vw-24px))] border border-white/[0.18] bg-[#090909] p-2 shadow-2xl shadow-black/70">
                  {([['home', House, 'Trang chủ'], ['videos', Clapperboard, 'Tất cả video'], ['discover', Compass, 'Khám phá'], ['saved', Bookmark, 'Đã lưu'], ['profile', ShieldCheck, 'Hồ sơ']] as const).map(([tab, Icon, label]) => (
                    <button key={tab} type="button" onClick={() => selectTab(tab)} aria-current={activeTab === tab ? 'page' : undefined} className={`flex min-h-12 w-full items-center gap-3 border-b border-white/[0.08] px-3 text-left text-sm transition-colors hover:bg-white/[0.06] ${activeTab === tab ? 'bg-white/[0.07] text-white' : 'text-zinc-400'}`}>
                      <Icon className="h-4 w-4" /><span className="flex-1">{label}</span>{activeTab === tab && <span className="h-1.5 w-1.5 bg-white" />}
                    </button>
                  ))}
                  {adminMenuUnlocked && <button type="button" onClick={() => { setMenuOpen(false); setAdminPasswordOpen(true); setAdminLoginError(''); }} className="mt-2 flex min-h-12 w-full items-center gap-3 border border-white/[0.12] px-3 text-left text-sm text-zinc-200 transition-colors hover:bg-white/[0.06]"><ShieldCheck className="h-4 w-4" />Quản trị</button>}
                </nav>
              </>
            )}
          </header>

          <main className="space-y-5 px-4 pt-4">
            {activeTab === 'player' ? (
              activeVideo ? (
                <section aria-label="Phát video" className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h1 className="font-display text-xl font-bold text-white">Phát video</h1>
                    <button type="button" onClick={() => selectTab('videos')} className="min-h-[40px] border border-white/[0.16] px-3 text-xs text-zinc-200">Quay lại</button>
                  </div>
                  <VideoPlayerModal key={activeVideo.id} embedded item={activeVideo} upNext={upNext} isSaved={savedIds.includes(activeVideo.id)} onClose={() => selectTab('videos')} onSelectVideo={(item) => { void openVideo(item); }} onToggleSave={toggleSave} onOpenShare={openShare} />
                </section>
              ) : <p className="border border-white/15 p-6 text-center text-sm text-zinc-400">Chọn một video để phát.</p>
            ) : activeTab === 'profile' ? (
              <section className="space-y-4">
                <h1 className="font-display text-2xl font-bold text-white">Hồ sơ</h1>
                <p className="text-sm text-zinc-400">{account === 'loading' ? 'Đang tải tài khoản…' : account === 'error' ? 'Không thể tải tài khoản.' : account ? account.displayName || account.email : 'Khách · chưa đăng nhập'}</p>
                <button type="button" onClick={() => selectTab('saved')} className="min-h-[44px] w-full border border-white/15 px-3 text-left text-sm text-white">Nội dung đã lưu</button>
              </section>
            ) : activeTab === 'discover' ? (
              <section className="space-y-4">
                <div className="grid grid-cols-2 border border-white/15" aria-label="Chuyển nội dung"><button type="button" onClick={() => selectTab('discover')} className="min-h-11 bg-white text-xs font-bold tracking-[0.16em] text-black">DISCOVER</button><button type="button" onClick={() => selectTab('videos')} className="min-h-11 text-xs font-bold tracking-[0.16em] text-zinc-300">TẤT CẢ</button></div>
                <div><p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">DISCOVER</p><h1 className="font-display text-2xl font-bold text-white">Khám phá video</h1></div>
                <DiscoveryCategoryHub selectedCategory={category} onSelectCategory={(value) => { setCategory(value); setQuery(''); }} onSelect={(term) => { setCategory('all'); setQuery(term); setActiveTab('videos'); setMenuOpen(false); }} />
                <section aria-label="Video theo chủ đề DISCOVER" className="space-y-3">
                  <div className="flex items-center justify-between"><h2 className="font-display text-base font-semibold text-white">{category === 'all' ? 'TẤT CẢ CHỦ ĐỀ' : CATEGORY_OPTIONS.find((entry) => entry.id === category)?.label.toUpperCase()}</h2><span className="font-mono text-xs text-zinc-400">{visibleItems.length} video</span></div>
                  {visibleItems.length === 0 ? <p className="border border-white/15 p-5 text-sm text-zinc-400">Chưa có video trong chủ đề này.</p> : <div className="grid grid-cols-2 gap-3">{visibleItems.map((item) => <MediaCard key={item.id} item={item} isSaved={savedIds.includes(item.id)} onPlay={(value) => { void openVideo(value); }} onToggleSave={toggleSave} />)}</div>}
                </section>
              </section>
            ) : (
              <>
                {activeTab !== 'saved' && <div className="grid grid-cols-2 border border-white/15" aria-label="Chuyển nội dung"><button type="button" onClick={() => selectTab('discover')} className="min-h-11 text-xs font-bold tracking-[0.16em] text-zinc-300">DISCOVER</button><button type="button" onClick={() => selectTab('videos')} className={`min-h-11 text-xs font-bold tracking-[0.16em] ${activeTab === 'videos' ? 'bg-white text-black' : 'text-zinc-300'}`}>TẤT CẢ</button></div>}
                {activeTab === 'home' && heroItem && <section aria-label="Video nổi bật tự động" className="relative isolate min-h-[330px] overflow-hidden border border-white/15 bg-zinc-950" data-testid="random-video-banner"><img src={resolveAppUrl(heroItem.thumbnail!)} alt={`Ảnh bìa: ${heroItem.title}`} className="absolute inset-0 h-full w-full object-cover" loading="eager" decoding="async" /><div className="absolute inset-0 bg-gradient-to-t from-black via-black/35 to-black/10" /><div className="absolute inset-x-0 bottom-0 space-y-3 p-4"><p className="font-mono text-[10px] tracking-[0.2em] text-zinc-300">VIDEO ĐÃ PHÊ DUYỆT · TỰ ĐỘNG ĐỔI MỖI 5 GIÂY</p><h1 className="line-clamp-2 font-display text-2xl font-bold text-white">{heroItem.title}</h1><p className="line-clamp-2 text-xs text-zinc-300">{heroItem.description || heroItem.categoryLabel}</p><button type="button" onClick={() => { void openVideo(heroItem); }} className="min-h-11 border border-white bg-white px-5 text-xs font-bold tracking-wider text-black">PHÁT VIDEO</button></div></section>}
                {activeTab !== 'home' && <section aria-label="Tiêu đề danh sách video"><h1 className="font-display text-2xl font-bold tracking-tight text-white">{activeTab === 'saved' ? 'Video đã lưu' : 'Tất cả video'}</h1></section>}
                {recentItems.length > 0 && activeTab !== 'saved' && (
                  <section aria-label="Đã xem gần đây" className="space-y-2">
                    <div className="flex items-center justify-between"><h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-300">Đã xem gần đây</h2><button type="button" onClick={() => setRecentIds([])} className="text-xs text-zinc-400">Xóa</button></div>
                    <div className="flex gap-2 overflow-x-auto pb-1">{recentItems.map((item) => <button key={item.id} type="button" onClick={() => { void openVideo(item); }} className="min-h-[38px] shrink-0 border border-white/15 px-3 text-xs text-white">{item.title}</button>)}</div>
                  </section>
                )}
                <section aria-label="Tìm kiếm và lọc video" className="space-y-3">
                  <div className="relative"><label htmlFor="video-search" className="sr-only">Tìm video</label><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" /><input id="video-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm phim, tài liệu…" className="min-h-[44px] w-full border border-white/15 bg-[#080808] pl-10 pr-3 text-base text-white placeholder:text-zinc-500" /></div>
                  <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => selectTab('discover')} className="min-h-[42px] border border-white/15 bg-black px-2 text-xs font-semibold tracking-wider text-white">DISCOVER · CHỦ ĐỀ</button><select aria-label="Sắp xếp" value={sort} onChange={(event) => setSort(event.target.value as SortMode)} className="min-h-[42px] border border-white/15 bg-black px-2 text-xs text-white"><option value="featured">Nổi bật</option><option value="views">Lượt xem</option><option value="duration">Thời lượng</option></select></div>
                </section>
                {catalogError && <p role="alert" className="border border-amber-500/40 p-3 text-xs text-amber-200">{catalogError}</p>}
                {playbackError && <div role="alert" className="flex items-center gap-2 border border-amber-500/40 p-3 text-xs text-amber-200"><span className="flex-1">{playbackError}</span><button type="button" onClick={() => setPlaybackError('')} aria-label="Đóng thông báo"><X className="h-4 w-4" /></button></div>}
                <section aria-label="Danh sách video" data-testid="video-feed" className="space-y-3">
                  <div className="flex items-center justify-between"><h2 className="font-display text-base font-semibold text-white">Video</h2><span className="font-mono text-xs text-zinc-400">{visibleItems.length} video</span></div>
                  {!catalogLoaded ? <p className="border border-white/15 p-5 text-sm text-zinc-400">Đang tải danh mục video…</p> : visibleItems.length === 0 ? <p className="border border-white/15 p-5 text-sm text-zinc-400">{activeTab === 'saved' ? 'Chưa có video đã lưu.' : 'Chưa có video đủ điều kiện công khai.'}</p> : <div className="grid grid-cols-2 gap-3">{visibleItems.map((item) => <MediaCard key={item.id} item={item} isSaved={savedIds.includes(item.id)} onPlay={(value) => { void openVideo(value); }} onToggleSave={toggleSave} />)}</div>}
                </section>
              </>
            )}
          </main>


        </div>
        <DragShareFloat activeVideoId={activeVideo?.id} isOpen={shareOpen} expandSignal={shareSignal} onDismiss={() => setShareOpen(false)} />
      </div>

      {adminPasswordOpen && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 px-5">
        <section role="dialog" aria-modal="true" aria-labelledby="admin-password-title" className="w-full max-w-[380px] border border-white/20 bg-[#090909] p-5">
          <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500">KinoStream · ADMIN</p>
          <h2 id="admin-password-title" className="mt-3 text-xl font-bold text-white">Xác thực quản trị</h2>
          <p className="mt-2 text-sm text-zinc-400">Nhập mật khẩu quản trị để tiếp tục.</p>
          <form onSubmit={submitAdminPassword} className="mt-4 space-y-3">
            <label htmlFor="admin-entry-password" className="sr-only">Mật khẩu quản trị</label>
            <input id="admin-entry-password" type="password" autoComplete="current-password" required value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} placeholder="Mật khẩu quản trị" className="min-h-[46px] w-full border border-white/20 bg-black px-3 text-base text-white placeholder:text-zinc-600" />
            {adminLoginError && <p role="alert" className="border border-red-500/40 p-3 text-xs text-red-200">{adminLoginError}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={adminLoginLoading} onClick={() => { setAdminPasswordOpen(false); setAdminPassword(''); setAdminLoginError(''); }} className="min-h-[44px] border border-white/20 px-3 text-sm text-zinc-300 disabled:opacity-50">Hủy</button>
              <button type="submit" disabled={adminLoginLoading || !adminPassword} className="min-h-[44px] bg-white px-3 text-sm font-semibold text-black disabled:opacity-50">{adminLoginLoading ? 'Đang xác thực…' : 'Xác nhận'}</button>
            </div>
          </form>
        </section>
      </div>}
      {!ageAllowed && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 px-5"><section role="dialog" aria-modal="true" aria-labelledby="vitamin-age-title" className="w-full max-w-[380px] border border-white/20 bg-[#100b1c] p-5"><p className="text-[10px] font-semibold tracking-[0.22em] text-violet-200">VITAMIN.LIVE · AGE GATE</p><h2 id="vitamin-age-title" className="mt-3 text-2xl font-bold text-white">Chỉ dành cho người trưởng thành</h2><p className="mt-2 text-sm leading-6 text-zinc-300">Nền tảng dành cho người từ đủ 18 tuổi.</p><label className="mt-4 flex items-start gap-3 border border-white/15 p-3 text-xs text-zinc-200"><input ref={ageCheckboxRef} type="checkbox" checked={ageConfirmed} onChange={(event) => setAgeConfirmed(event.target.checked)} className="mt-1 h-4 w-4" />Tôi xác nhận mình đã đủ 18 tuổi.</label><button type="button" disabled={!ageConfirmed} onClick={() => { try { window.localStorage.setItem('vitamin_age_gate_v1', 'accepted'); } catch { /* storage unavailable */ } setAgeAllowed(true); }} className="mt-4 min-h-[46px] w-full bg-white px-4 text-sm font-bold text-black disabled:opacity-40">XÁC NHẬN VÀ TIẾP TỤC</button></section></div>}
      <Analytics />
      <SpeedInsights />
    </div>
  );
}
