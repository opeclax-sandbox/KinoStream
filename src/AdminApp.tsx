import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {ArrowLeft, Check, LogOut, Play, RefreshCw, Search, ShieldCheck, XCircle} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {MediaItem, toggleSavedId} from './utils/mediaCatalog';
import {resolveAppUrl} from './utils/assetUrl';

type Status = 'pending' | 'approved' | 'rejected';
type VideoRecord = {
  id: string;
  title: string;
  source_type?: string;
  external_url?: string | null;
  content_type?: string | null;
  size_bytes?: number | null;
  created_at?: string;
  moderation_status: Status;
};
type ApiResult = {authenticated?: boolean; ok?: boolean; error?: string; total?: number; items?: VideoRecord[]};
type Notice = {kind: 'success' | 'error'; text: string} | null;

const SAVED_KEY = 'kinostream_saved_ids_v1';
const BADGES: Record<Status, string> = {
  pending: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  approved: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  rejected: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

function toMediaItem(record: VideoRecord): MediaItem {
  const url = record.external_url || '';
  const tag = record.content_type || (url.toLowerCase().includes('.m3u8') ? 'HLS' : 'Direct');
  return {
    id: record.id,
    title: record.title || 'Video chưa có tiêu đề',
    subtitle: record.source_type || 'Nguồn video',
    description: 'Bản xem thử quản trị. Trạng thái công khai không bị thay đổi khi mở xem thử.',
    category: 'cinema',
    categoryLabel: 'Chưa phân loại',
    durationSec: 0,
    views: 0,
    year: new Date(record.created_at || Date.now()).getFullYear(),
    resolution: '1080p',
    hlsTag: tag,
    director: record.source_type || 'Nguồn nhập',
    thumbnail: null,
    accentGradient: 'from-zinc-900 via-[#1e1e22] to-[#161618]',
    streamUrl: url,
  };
}

export default function AdminApp() {
  const [password, setPassword] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [busy, setBusy] = useState(false);
  const [records, setRecords] = useState<VideoRecord[]>([]);
  const [counts, setCounts] = useState<Record<Status, number>>({pending: 0, approved: 0, rejected: 0});
  const [filter, setFilter] = useState<Status | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch { return []; }
  });

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {'content-type': 'application/json', ...(init.headers || {})},
    });
    const payload = await response.json().catch(() => ({})) as ApiResult;
    if (!response.ok) {
      if (response.status === 401) setAuthenticated(false);
      throw new Error(payload.error || 'Yêu cầu thất bại (' + response.status + ').');
    }
    return payload;
  }, []);

  const reload = useCallback(async () => {
    const [list, pending, approved, rejected] = await Promise.all([
      api('/api/admin/videos?status=' + filter + '&limit=100&offset=0'),
      api('/api/admin/videos?status=pending&limit=1&offset=0'),
      api('/api/admin/videos?status=approved&limit=1&offset=0'),
      api('/api/admin/videos?status=rejected&limit=1&offset=0'),
    ]);
    setRecords(list.items || []);
    setCounts({pending: pending.total || 0, approved: approved.total || 0, rejected: rejected.total || 0});
  }, [api, filter]);

  useEffect(() => {
    let active = true;
    void api('/api/session').then((result) => {
      if (active && result.authenticated) setAuthenticated(true);
    }).catch(() => {
      if (active) setNotice({kind: 'error', text: 'Không thể kiểm tra phiên quản trị. Kiểm tra cấu hình Preview.'});
    }).finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!authenticated) return;
    setBusy(true);
    void reload().catch((error) => setNotice({kind: 'error', text: error instanceof Error ? error.message : 'Không thể tải danh sách.'}))
      .finally(() => setBusy(false));
  }, [authenticated, reload]);

  useEffect(() => {
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(savedIds)); } catch { /* UI preference only */ }
  }, [savedIds]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return records;
    return records.filter((item) => (item.title + ' ' + item.id + ' ' + (item.source_type || '')).toLowerCase().includes(query));
  }, [records, search]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    try {
      await api('/api/session/login', {method: 'POST', body: JSON.stringify({password})});
      setPassword('');
      setAuthenticated(true);
      setNotice({kind: 'success', text: 'Đăng nhập quản trị thành công.'});
    } catch (error) {
      setNotice({kind: 'error', text: error instanceof Error ? error.message : 'Đăng nhập thất bại.'});
    } finally { setBusy(false); }
  };

  const logout = async () => {
    setBusy(true);
    try {
      await api('/api/session/logout', {method: 'POST', body: '{}'});
      setAuthenticated(false);
      setRecords([]);
      setNotice({kind: 'success', text: 'Đã đăng xuất.'});
    } catch (error) {
      setNotice({kind: 'error', text: error instanceof Error ? error.message : 'Không thể đăng xuất.'});
    } finally { setBusy(false); }
  };

  const changeStatus = async (record: VideoRecord, status: 'approved' | 'rejected') => {
    const verb = status === 'approved' ? 'phê duyệt' : 'từ chối';
    if (!window.confirm('Xác nhận ' + verb + ' video “' + record.title + '”?')) return;
    setBusy(true);
    try {
      await api('/api/admin/videos/' + encodeURIComponent(record.id) + '/status', {
        method: 'PATCH', body: JSON.stringify({status}),
      });
      await reload();
      setNotice({kind: 'success', text: 'Máy chủ đã xác nhận ' + verb + ' video.'});
    } catch (error) {
      setNotice({kind: 'error', text: error instanceof Error ? error.message : 'Không thể cập nhật trạng thái.'});
    } finally { setBusy(false); }
  };

  const statusLabel = (status: Status) => status === 'pending' ? 'Chờ duyệt' : status === 'approved' ? 'Đã duyệt' : 'Từ chối';

  return (
    <div className="min-h-dvh w-full bg-black text-[#EDEDED]">
      <div className="admin-portrait-shell min-h-dvh w-full border-x border-white/[0.12] bg-black pb-12">
        <header className="vercel-bar sticky top-0 z-30 border-b border-white/[0.12]">
          <div className="flex h-12 items-center justify-between gap-3 px-4">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-4 w-4 shrink-0 text-white" />
              <span className="font-display text-base font-bold tracking-tight text-white">KinoStream Admin</span>
            </div>
            <div className="flex items-center gap-2">
              {authenticated && <button type="button" onClick={() => void logout()} disabled={busy} className="inline-flex min-h-[34px] items-center gap-1.5 border border-white/20 px-2.5 text-xs text-zinc-200"><LogOut size={14}/> Đăng xuất</button>}
              <a href={resolveAppUrl('/')} className="inline-flex min-h-[34px] items-center gap-1.5 border border-white/[0.16] px-2.5 text-xs text-zinc-200"><ArrowLeft size={14}/> Trang chủ</a>
            </div>
          </div>
        </header>

        <main className="space-y-4 px-4 pt-4">
          {!authenticated ? (
            <section className="mx-auto mt-12 max-w-sm space-y-4 border border-white/15 p-5">
              <div>
                <h1 className="font-display text-xl font-semibold text-white">Đăng nhập quản trị</h1>
                <p className="mt-1 text-sm text-zinc-400">Phiên được bảo vệ bằng cookie HttpOnly. Mật khẩu không được lưu trên thiết bị.</p>
              </div>
              {checkingSession && <p className="text-xs text-zinc-500">Đang kiểm tra phiên…</p>}
              <form onSubmit={login} className="space-y-3">
                <label htmlFor="admin-password" className="block text-xs text-zinc-300">Mật khẩu quản trị</label>
                <input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="min-h-[46px] w-full border border-white/20 bg-black px-3 text-base text-white" placeholder="Nhập mật khẩu" />
                <button disabled={busy || !password} className="min-h-[44px] w-full border border-white bg-white text-xs font-semibold text-black disabled:opacity-40">{busy ? 'Đang xác thực…' : 'Đăng nhập'}</button>
              </form>
            </section>
          ) : (
            <>
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-xl font-bold text-white">Hàng đợi kiểm duyệt</h1>
                    <p className="mt-1 text-xs text-zinc-400">Dữ liệu và trạng thái được đọc trực tiếp từ ai-bot.</p>
                  </div>
                  <button type="button" onClick={() => void reload()} disabled={busy} aria-label="Tải lại" className="flex h-10 w-10 items-center justify-center border border-white/20 text-white"><RefreshCw size={16}/></button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['pending','approved','rejected'] as Status[]).map((status) => (
                    <button key={status} type="button" onClick={() => setFilter(status)} className={'border px-2 py-3 text-left ' + (filter === status ? BADGES[status] : 'border-white/15 bg-black text-zinc-400')}>
                      <span className="block text-[10px]">{statusLabel(status)}</span>
                      <span className="mt-1 block font-mono text-lg tabular-nums">{counts[status]}</span>
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setFilter('all')} className={'min-h-9 w-full border text-xs ' + (filter === 'all' ? 'border-white bg-white text-black' : 'border-white/20 text-zinc-300')}>Xem tất cả video</button>
              </section>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"/>
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tiêu đề hoặc ID…" className="min-h-[44px] w-full border border-white/15 bg-[#080808] pl-10 pr-3 text-base text-white"/>
              </div>
              {busy && <p className="text-xs text-zinc-500">Đang đồng bộ với máy chủ…</p>}
              {filtered.length === 0 ? (
                <div className="border border-white/15 px-4 py-10 text-center">
                  <p className="text-sm text-white">Không có video trong bộ lọc này.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filtered.map((record) => (
                    <article key={record.id} className="space-y-3 border border-white/15 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className={'border px-2 py-1 font-mono text-[10px] ' + BADGES[record.moderation_status]}>{statusLabel(record.moderation_status)}</span>
                        <span className="text-[10px] text-zinc-500">{record.source_type || 'Video'} · {record.content_type || 'unknown'}</span>
                      </div>
                      <div>
                        <h2 className="text-sm font-semibold text-white">{record.title || 'Không có tiêu đề'}</h2>
                        <p className="mt-1 break-all font-mono text-[10px] text-zinc-500">{record.id}</p>
                        <p className="mt-1 break-all text-xs text-zinc-400">{record.external_url || 'Chưa có URL nguồn'}</p>
                      </div>
                      <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
                        {record.external_url && <button type="button" onClick={() => setActiveVideo(toMediaItem(record))} className="inline-flex min-h-9 items-center gap-1.5 bg-white px-3 text-xs font-semibold text-black"><Play size={14}/> Phát thử</button>}
                        {record.moderation_status !== 'approved' && <button type="button" disabled={busy} onClick={() => void changeStatus(record, 'approved')} className="inline-flex min-h-9 items-center gap-1.5 border border-emerald-500/40 px-3 text-xs text-emerald-300"><Check size={14}/> Duyệt</button>}
                        {record.moderation_status !== 'rejected' && <button type="button" disabled={busy} onClick={() => void changeStatus(record, 'rejected')} className="inline-flex min-h-9 items-center gap-1.5 border border-rose-500/40 px-3 text-xs text-rose-300"><XCircle size={14}/> Từ chối</button>}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
          {notice && <div role="status" className={'border px-3 py-3 text-xs ' + (notice.kind === 'error' ? 'border-rose-500/40 text-rose-200' : 'border-white/20 text-zinc-200')}>{notice.text}</div>}
        </main>
      </div>
      {activeVideo && <VideoPlayerModal item={activeVideo} upNext={[]} isSaved={savedIds.includes(activeVideo.id)} onClose={() => setActiveVideo(null)} onSelectVideo={setActiveVideo} onToggleSave={(id) => setSavedIds((prev) => toggleSavedId(prev, id))} onOpenShare={() => {}}/>}
      <Analytics />
    </div>
  );
}
