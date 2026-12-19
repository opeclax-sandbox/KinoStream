import {ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Link2,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {
  AdminSourceRecord, AdminSourceStatus, DIRECT_URL_SAMPLES, adminSourceToMediaItem,
  createDirectStreamSource, inferStreamTag, parseAdminCandidateImport,
} from './utils/adminSources';
import {MediaCategory, MediaItem, StreamQuality, toggleSavedId} from './utils/mediaCatalog';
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

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const API_TOKEN_STORAGE_KEY = 'kinostream_hgxxx_admin_token_v1';

const STATUS_BADGE: Record<AdminSourceStatus, {label: string; className: string}> = {
  pending: {
    label: 'Chờ duyệt',
    className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  approved: {
    label: 'Đã duyệt',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  rejected: {
    label: 'Từ chối',
    className: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
};

export default function AdminApp() {
  const [sources, setSources] = useState<AdminSourceRecord[]>([]);
  const [apiToken, setApiToken] = useState(() => {
    try { return window.localStorage.getItem(API_TOKEN_STORAGE_KEY) || ''; } catch { return ''; }
  });
  const [isApiConnected, setIsApiConnected] = useState(() => {
    try { return Boolean(window.localStorage.getItem(API_TOKEN_STORAGE_KEY)); } catch { return false; }
  });
  const [isConnecting, setIsConnecting] = useState(false);
  const apiBase = (import.meta.env?.VITE_HGXXX_API_BASE || 'https://ai-bot-preview.opeclax-ai.workers.dev').replace(/\/$/, '');
  const apiRequest = async (path: string, init: RequestInit = {}) => {
    if (!apiToken.trim()) throw new Error('Nhập Admin API token để kết nối HGXXX.');
    const response = await fetch(apiBase + path, {...init, headers: {authorization: 'Bearer ' + apiToken.trim(), 'content-type': 'application/json', ...(init.headers || {})}});
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || ('HGXXX API ' + response.status));
    return payload;
  };
  const reloadSources = async () => {
    const payload = await apiRequest('/api/admin/video-sources');
    setSources((payload.items || []).map((item: any): AdminSourceRecord => {
      let metadata = item.metadata;
      if (!metadata && typeof item.metadata_json === 'string') {
        try {
          metadata = JSON.parse(item.metadata_json);
        } catch {
          metadata = {};
        }
      }
      return {
        id: item.id, title: item.title, subtitle: item.stream_type || (item.stream_url ? 'Nguồn ' + item.provider : 'Metadata · chưa có URL phát'),
        description: item.description || '', category: ['cinema','documentary','music','sports','culture'].includes(item.category) ? item.category : 'cinema',
        categoryLabel: item.category || 'Chờ phân loại',
        streamUrl: item.stream_url || item.manifest_url || metadata?.manifest_url || metadata?.source_manifest_url || '',
        resolution: '1080p',
        durationSec: 0, origin: item.provider,
        status: item.status === 'approved' ? 'approved' : item.status === 'rejected' || item.status === 'blocked' ? 'rejected' : 'pending',
        createdAt: item.created_at,
      };
    }));
  };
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
  const handleAddDirectSource = async (targetStatus: AdminSourceStatus) => {
    const created = createDirectStreamSource({
      title: directTitle, streamUrl: directUrl, category: directCategory,
      resolution: directResolution, status: 'pending',
    });
    if (created.error || !created.record) {
      setNotice({type: 'error', message: created.error || 'URL không hợp lệ.'});
      return;
    }

    let evidence: {distribution: string; age: string; consent: string; validUntil: string} | null = null;
    if (targetStatus === 'approved') {
      const distribution = window.prompt('Tham chiếu bằng chứng quyền phân phối:');
      if (!distribution) return;
      const age = window.prompt('Tham chiếu bằng chứng xác minh độ tuổi:');
      if (!age) return;
      const consent = window.prompt('Tham chiếu bằng chứng đồng ý:');
      if (!consent) return;
      const validUntil = window.prompt('Ngày hết hạn bằng chứng (ISO 8601, phải ở tương lai):');
      if (!validUntil || !Number.isFinite(Date.parse(validUntil)) || Date.parse(validUntil) <= Date.now()) {
        setNotice({type: 'error', message: 'Ngày hết hạn không hợp lệ hoặc không ở tương lai. Nguồn chưa được nhập.'});
        return;
      }
      evidence = {distribution, age, consent, validUntil};
    }

    try {
      const imported = await apiRequest('/api/admin/video-sources/import', {
        method: 'POST',
        body: JSON.stringify({provider: 'kinostream', records: [{
          external_id: created.record.id, title: created.record.title,
          description: created.record.description, category: created.record.category,
          source_url: created.record.streamUrl, stream_url: created.record.streamUrl,
          stream_type: inferStreamTag(created.record.streamUrl),
        }]}),
      });
      const sourceId = imported.source_ids?.[0];
      if (!sourceId) {
        throw new Error(imported.duplicate_or_invalid
          ? 'Nguồn trùng lặp hoặc không hợp lệ; không có bản ghi mới để xử lý.'
          : 'HGXXX không trả về ID nguồn sau khi nhập.');
      }

      if (evidence) {
        await apiRequest('/api/admin/video-sources/' + encodeURIComponent(sourceId) + '/rights', {
          method: 'PATCH',
          body: JSON.stringify({
            distribution_rights_verified: true, age_verified: true, consent_verified: true,
            distribution_evidence_ref: evidence.distribution, age_evidence_ref: evidence.age,
            consent_evidence_ref: evidence.consent, valid_until: evidence.validUntil,
          }),
        });
        await apiRequest('/api/admin/video-sources/' + encodeURIComponent(sourceId) + '/review', {
          method: 'PATCH',
          body: JSON.stringify({action: 'approve', reason: 'Rights evidence references supplied by admin during source creation.'}),
        });
      }

      await reloadSources();
      setDirectUrl('');
      setDirectTitle('');
      setNotice({
        type: 'success',
        message: evidence
          ? 'Nguồn đã được nhập, ghi nhận bằng chứng và duyệt trên HGXXX.'
          : 'Đã đưa nguồn vào hàng chờ HGXXX. Nguồn chưa được xuất bản hoặc phát.',
      });
    } catch (error) {
      await reloadSources().catch(() => undefined);
      setNotice({
        type: 'error',
        message: error instanceof Error
          ? error.message + ' Nếu nguồn đã được nhập, nguồn vẫn ở trạng thái chờ duyệt.'
          : 'Không thể hoàn tất thao tác với HGXXX.',
      });
    }
  };

  const handleSubmitDirectSource = (event: FormEvent) => {
    event.preventDefault();
    void handleAddDirectSource('pending');
  };

  const handleImportCandidateFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = parseAdminCandidateImport(await file.text(), file.name);
      if (!parsed.records.length) {
        setNotice({type: 'error', message: 'Không có nguồn hợp lệ; đã chặn ' + parsed.blockedCount + ' mục.'});
      } else {
        await apiRequest('/api/admin/video-sources/import', {
          method: 'POST',
          body: JSON.stringify({
            provider: 'kinostream',
            records: parsed.records.map((record) => ({
              external_id: record.id, title: record.title, description: record.description,
              category: record.category, source_url: record.streamUrl, stream_url: record.streamUrl,
              stream_type: inferStreamTag(record.streamUrl),
              metadata: {
                origin: record.origin,
                imported_from: file.name,
                source_manifest_url: record.streamUrl,
                rights_status: 'pending_review',
                publication_status: 'hidden',
              },
            })),
          }),
        });
        await reloadSources();
        setNotice({type: 'success', message: 'Đã gửi ' + parsed.records.length + ' nguồn vào hàng chờ HGXXX. Trạng thái hidden / pending_review được giữ nguyên; xem thử chỉ dành cho quản trị.'});
      }
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể nhập tệp nguồn.'});
    } finally {
      event.target.value = '';
    }
  };

  const handleApprove = async (record: AdminSourceRecord) => {
    const distribution = window.prompt('Tham chiếu bằng chứng quyền phân phối:');
    const age = window.prompt('Tham chiếu bằng chứng xác minh độ tuổi:');
    const consent = window.prompt('Tham chiếu bằng chứng đồng ý:');
    const validUntil = window.prompt('Ngày hết hạn bằng chứng (ISO 8601):');
    if (!distribution || !age || !consent || !validUntil) {
      setNotice({type: 'error', message: 'Thiếu bằng chứng; nguồn vẫn chờ duyệt.'});
      return;
    }
    try {
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/rights', {
        method: 'PATCH',
        body: JSON.stringify({
          distribution_rights_verified: true, age_verified: true, consent_verified: true,
          distribution_evidence_ref: distribution, age_evidence_ref: age,
          consent_evidence_ref: consent, valid_until: validUntil,
        }),
      });
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/review', {
        method: 'PATCH',
        body: JSON.stringify({action: 'approve', reason: 'Evidence references submitted by reviewer.'}),
      });
      await reloadSources();
      setNotice({type: 'success', message: 'HGXXX đã ghi nhận duyệt ' + record.title + '.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'HGXXX từ chối duyệt.'});
    }
  };

  const handleReject = async (record: AdminSourceRecord) => {
    const reason = window.prompt('Lý do từ chối nguồn:', 'Không đủ bằng chứng quyền phát.');
    if (!reason) return;
    try {
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/review', {
        method: 'PATCH', body: JSON.stringify({action: 'reject', reason}),
      });
      await reloadSources();
      setNotice({type: 'success', message: 'Đã ghi nhận từ chối nguồn trên HGXXX.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể từ chối nguồn.'});
    }
  };

  const handleDelete = async (record: AdminSourceRecord) => {
    try {
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/review', {
        method: 'PATCH', body: JSON.stringify({action: 'block', reason: 'Blocked from KinoStream admin.'}),
      });
      await reloadSources();
      setNotice({type: 'success', message: 'Đã khóa nguồn trên HGXXX.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể khóa nguồn.'});
    }
  };

  const handleApproveAll = () => {
    setNotice({type: 'error', message: 'Không hỗ trợ duyệt hàng loạt. Mỗi nguồn cần bằng chứng quyền riêng.'});
  };

  const handlePlaySource = (record: AdminSourceRecord) => {
    const previewUrl = record.streamUrl.trim();
    if (!/^https:\/\//i.test(previewUrl)) {
      setNotice({type: 'error', message: 'Bản ghi chưa có manifest HLS HTTPS để xem thử trong quản trị.'});
      return;
    }
    // This is an authenticated admin-only preview. It deliberately bypasses the
    // public playback endpoint, which must continue to reject hidden/pending records.
    setActiveVideo({...adminSourceToMediaItem(record), streamUrl: previewUrl});
  };

  const upNextForAdmin = useMemo(() => {
    if (!activeVideo) return [];
    return sources
      .filter((s) => s.id !== activeVideo.id)
      .slice(0, 3)
      .map(adminSourceToMediaItem);
  }, [activeVideo, sources]);

  return (
    <div className="min-h-dvh w-full bg-black text-[#EDEDED]">
      {/* Strictly Mobile-Portrait Admin Shell (max-w-[420px], 16px rhythm, no PC layout) */}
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
          <section className="vercel-gloss rounded-none border border-white/[0.15] p-3 space-y-2">
            <div className="space-y-2">
              <label htmlFor="hgxxx-admin-token" className="block text-xs text-zinc-300">HGXXX Preview Admin API Token</label>
              <input
                id="hgxxx-admin-token"
                type="password"
                value={apiToken}
                disabled={isApiConnected || isConnecting}
                onChange={(event) => setApiToken(event.target.value)}
                placeholder={isApiConnected ? 'API key đã khóa sau khi kết nối' : 'Dán Admin API key vào đây'}
                autoComplete="off"
                enterKeyHint="done"
                className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 font-mono text-xs text-white disabled:cursor-not-allowed disabled:border-emerald-500/40 disabled:bg-zinc-950 disabled:text-zinc-400"
              />
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => void handleConfirmApiKey()}
                  disabled={!apiToken.trim() || isConnecting}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-none border border-white bg-white px-4 py-2 text-xs font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isConnecting ? 'Đang xác nhận…' : 'Xác nhận API key'}
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectApiKey}
                  disabled={!apiToken && !isApiConnected}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-none border border-rose-500/50 bg-rose-950/30 px-4 py-2 text-xs font-semibold text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Ngắt kết nối API key
                </button>
              </div>
              <p className="text-[11px] text-zinc-500">API: {apiBase} · trạng thái: {isApiConnected ? 'Token đã lưu / kết nối đã xác thực · ô token đã khóa' : 'Chưa xác thực · ô token đang mở'}. Khi mở lại trang, token đã lưu sẽ được kiểm tra lại trước khi khôi phục kết nối.</p>
              <p className="text-[10px] leading-4 text-amber-300/80">Lưu ý bảo mật: API key được lưu trong localStorage của trình duyệt trên thiết bị này sau khi xác nhận. Không dùng trên thiết bị công cộng hoặc trình duyệt có mã không đáng tin cậy. Nút ngắt kết nối chỉ xóa token đã lưu ở thiết bị, không thu hồi token trên máy chủ.</p>
            </div>
          </section>
          {/* Overview */}
          <section aria-label="Tổng quan quản trị" className="space-y-3">
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">
                Phê duyệt nguồn & URL
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                Nguồn vẫn hidden / pending_review. Chỉ phát thử trong phiên quản trị; không xuất bản.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="vercel-card rounded-none border border-white/[0.12] px-3.5 py-2.5">
                <p className="font-mono text-[11px] text-zinc-400">Tổng nguồn</p>
                <p className="font-mono text-lg font-semibold text-white tabular-nums">{counts.total}</p>
              </div>
              <div className="vercel-card rounded-none border border-amber-500/30 px-3.5 py-2.5">
                <p className="font-mono text-[11px] text-amber-300">Chờ duyệt</p>
                <p className="font-mono text-lg font-semibold text-amber-300 tabular-nums">{counts.pending}</p>
              </div>
              <div className="vercel-card rounded-none border border-emerald-500/30 px-3.5 py-2.5">
                <p className="font-mono text-[11px] text-emerald-300">Đã duyệt</p>
                <p className="font-mono text-lg font-semibold text-emerald-300 tabular-nums">{counts.approved}</p>
              </div>
              <div className="vercel-card rounded-none border border-rose-500/30 px-3.5 py-2.5">
                <p className="font-mono text-[11px] text-rose-300">Từ chối</p>
                <p className="font-mono text-lg font-semibold text-rose-300 tabular-nums">{counts.rejected}</p>
              </div>
            </div>
          </section>

          {notice && (
            <div
              role="status"
              className={`vercel-gloss flex items-center justify-between gap-2 rounded-none border px-3 py-2.5 text-xs ${
                notice.type === 'error'
                  ? 'border-amber-500/40 text-amber-200'
                  : 'border-white/[0.18] text-white'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>{notice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Đóng thông báo"
                className="rounded-none p-1 text-zinc-400 hover:text-white shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Direct Stream URL Player & Publisher */}
          <section
            aria-label="Nhập nguồn vào hàng chờ HGXXX"
            className="vercel-gloss rounded-none border border-white/[0.15] p-4 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <Link2 className="h-4 w-4 text-white" aria-hidden="true" />
                <span>Nhập URL phát video trực tiếp</span>
              </h2>
              <p className="font-mono text-[11px] text-zinc-400">
                Hỗ trợ .m3u8 (HLS), .mp4, .webm
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {DIRECT_URL_SAMPLES.map((sample) => (
                <button
                  key={sample.url}
                  type="button"
                  onClick={() => {
                    setDirectUrl(sample.url);
                    setDirectTitle(sample.title);
                    setDirectCategory(sample.category);
                  }}
                  className="min-h-[34px] rounded-none border border-white/[0.14] bg-black px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-white/40 whitespace-nowrap"
                >
                  Mẫu: {sample.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmitDirectSource} className="space-y-3">
              <div>
                <label htmlFor="direct-stream-url" className="block text-xs font-medium text-zinc-300 mb-1">
                  URL luồng phát video *
                </label>
                <input
                  id="direct-stream-url"
                  type="url"
                  value={directUrl}
                  onChange={(e) => setDirectUrl(e.target.value)}
                  placeholder="https://example.com/live/stream.m3u8"
                  className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
                />
              </div>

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

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Gửi nguồn chờ duyệt</span>
                </button>

                <div>
                  <button
                    type="button"
                    onClick={() => handleAddDirectSource('approved')}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-none border border-emerald-500/40 bg-emerald-600/20 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Nhập, xác minh và duyệt</span>
                  </button>
                  <p className="mt-1 text-[10px] leading-4 text-zinc-500">
                    Chỉ xuất bản sau khi cung cấp đủ tham chiếu bằng chứng quyền phân phối, độ tuổi, đồng ý và ngày hết hạn.
                  </p>
                </div>
              </div>
            </form>
          </section>

          {/* Moderation Queue */}
          <section aria-label="Danh sách phê duyệt nguồn tích hợp" className="space-y-3">
            <div className="relative">
              <label htmlFor="admin-source-search" className="sr-only">
                Tìm kiếm nguồn theo tên hoặc URL
              </label>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                id="admin-source-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nguồn theo tiêu đề, URL..."
                className="min-h-[44px] w-full rounded-none border border-white/[0.14] bg-[#080808] pl-10 pr-4 text-base text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.m3u,.m3u8,application/json,text/plain"
                onChange={handleImportCandidateFile}
                className="sr-only"
                aria-label="Nạp tệp nguồn tích hợp JSON hoặc M3U"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="vercel-card inline-flex min-h-[42px] items-center justify-center gap-2 rounded-none border border-white/[0.16] px-4 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
              >
                <Upload className="h-4 w-4" />
                <span>Nạp tệp nguồn (JSON / M3U)</span>
              </button>

              {counts.pending > 0 && (
                <button
                  type="button"
                  onClick={handleApproveAll}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-none bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Check className="h-4 w-4" />
                  <span>Phê duyệt tất cả ({counts.pending})</span>
                </button>
              )}
            </div>

            <div role="tablist" aria-label="Lọc trạng thái phê duyệt" className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  {id: 'all', label: `Tất cả (${counts.total})`},
                  {id: 'pending', label: `Chờ duyệt (${counts.pending})`},
                  {id: 'approved', label: `Đã duyệt (${counts.approved})`},
                  {id: 'rejected', label: `Từ chối (${counts.rejected})`},
                ] as const
              ).map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterTab(tab.id)}
                    className={`min-h-[38px] rounded-none border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-white bg-white text-black'
                        : 'border-white/[0.14] bg-[#080808] text-zinc-300 hover:border-white/35 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {filteredSources.length === 0 ? (
              <div className="vercel-gloss rounded-none border border-white/[0.14] px-4 py-10 text-center">
                <p className="font-display text-base font-semibold text-white">
                  Không có nguồn nào trong trạng thái này
                </p>
                <p className="mt-1 text-sm text-zinc-400">
                  Nhập URL trực tiếp ở trên hoặc nạp thêm tệp JSON / M3U.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {filteredSources.map((src) => {
                  const badge = STATUS_BADGE[src.status];
                  const tag = src.streamUrl ? inferStreamTag(src.streamUrl) : 'Metadata only';
                  return (
                    <article
                      key={src.id}
                      className="vercel-card flex flex-col justify-between gap-3 rounded-none border border-white/[0.14] p-4"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">
                            {src.streamUrl ? `${tag} · ${src.resolution}` : 'Chưa có URL phát'}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-display text-base font-semibold text-white line-clamp-1">
                            {src.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-zinc-400 line-clamp-2">{src.description}</p>
                        </div>

                        <div className="border border-white/[0.1] bg-black px-2.5 py-2 font-mono text-[11px] text-zinc-300 truncate" title={src.streamUrl}>
                          {src.streamUrl || 'Metadata đã nhập · chưa có URL phát'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.1]">
                        <button
                          type="button"
                          onClick={() => void handlePlaySource(src)}
                          disabled={!src.streamUrl}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>{src.streamUrl ? 'Phát thử' : 'Chưa có URL phát'}</span>
                        </button>

                        {src.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleApprove(src)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35 whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Phê duyệt</span>
                          </button>
                        )}

                        {src.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleReject(src)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none border border-white/[0.16] bg-black px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/35 whitespace-nowrap"
                          >
                            <XCircle className="h-3.5 w-3.5 text-rose-400" />
                            <span>Từ chối</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDelete(src)}
                          aria-label={`Xóa nguồn ${src.title}`}
                          className="ml-auto inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-none border border-white/[0.14] bg-black text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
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

      {activeVideo && (
        <VideoPlayerModal
          item={activeVideo}
          upNext={upNextForAdmin}
          isSaved={savedIds.includes(activeVideo.id)}
          onClose={() => setActiveVideo(null)}
          onSelectVideo={(next) => setActiveVideo(next)}
          onToggleSave={(id) => setSavedIds((prev) => toggleSavedId(prev, id))}
          onOpenShare={() => {}}
        />
      )}

      {/* Vercel Web Analytics */}
      <Analytics />
    </div>
  );
}
