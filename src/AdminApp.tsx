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
  ADMIN_SOURCES_STORAGE_KEY,
  AdminSourceRecord,
  AdminSourceStatus,
  CUSTOM_CATALOG_STORAGE_KEY,
  DEFAULT_ADMIN_SOURCES,
  DIRECT_URL_SAMPLES,
  adminSourceToMediaItem,
  approveAllPendingSources,
  createDirectStreamSource,
  getApprovedMediaItems,
  inferStreamTag,
  parseAdminCandidateImport,
  removeAdminSource,
  setAdminSourceStatus,
  validateDirectStreamUrl,
} from './utils/adminSources';
import {MediaCategory, MediaItem, StreamQuality, toggleSavedId} from './utils/mediaCatalog';
import {resolveAppUrl} from './utils/assetUrl';

type FilterTab = 'all' | AdminSourceStatus;

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';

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
  const [sources, setSources] = useState<AdminSourceRecord[]>(() => {
    try {
      const raw = window.localStorage.getItem(ADMIN_SOURCES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return DEFAULT_ADMIN_SOURCES;
  });

  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is string => typeof id === 'string');
        }
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const [directUrl, setDirectUrl] = useState('');
  const [directTitle, setDirectTitle] = useState('');
  const [directCategory, setDirectCategory] = useState<Exclude<MediaCategory, 'all'>>('cinema');
  const [directResolution, setDirectResolution] = useState<StreamQuality>('1080p');
  const [notice, setNotice] = useState<{type: 'success' | 'error'; message: string} | null>(null);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(ADMIN_SOURCES_STORAGE_KEY, JSON.stringify(sources));
      window.localStorage.setItem(
        CUSTOM_CATALOG_STORAGE_KEY,
        JSON.stringify(getApprovedMediaItems(sources))
      );
    } catch {
      // Ignore storage write errors
    }
  }, [sources]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds));
    } catch {
      // Ignore
    }
  }, [savedIds]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const s of sources) {
      if (s.status === 'pending') pending += 1;
      else if (s.status === 'approved') approved += 1;
      else rejected += 1;
    }
    return {total: sources.length, pending, approved, rejected};
  }, [sources]);

  const filteredSources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sources.filter((item) => {
      if (filterTab !== 'all' && item.status !== filterTab) {
        return false;
      }
      if (!q) {
        return true;
      }
      return `${item.title} ${item.streamUrl} ${item.origin} ${item.categoryLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [sources, filterTab, searchQuery]);

  const handlePlayDirectUrl = (event?: FormEvent) => {
    event?.preventDefault();
    const check = validateDirectStreamUrl(directUrl);
    if (!check.valid || !check.normalizedUrl) {
      setNotice({type: 'error', message: check.error ?? 'URL không hợp lệ.'});
      return;
    }
    const created = createDirectStreamSource({
      title: directTitle || 'Phát trực tiếp từ URL',
      streamUrl: check.normalizedUrl,
      category: directCategory,
      resolution: directResolution,
      status: 'pending',
    });
    if (created.error || !created.record) {
      setNotice({type: 'error', message: created.error ?? 'Không thể mở URL.'});
      return;
    }
    setNotice(null);
    setActiveVideo(adminSourceToMediaItem(created.record));
  };

  const handleAddDirectSource = (targetStatus: AdminSourceStatus) => {
    const created = createDirectStreamSource({
      title: directTitle,
      streamUrl: directUrl,
      category: directCategory,
      resolution: directResolution,
      status: targetStatus,
    });
    if (created.error || !created.record) {
      setNotice({type: 'error', message: created.error ?? 'Không thể thêm nguồn.'});
      return;
    }
    const record = created.record;
    setSources((prev) => [record, ...prev]);
    setDirectUrl('');
    setDirectTitle('');
    setNotice({
      type: 'success',
      message:
        targetStatus === 'approved'
          ? `Đã phê duyệt và xuất bản "${record.title}" lên trang chủ.`
          : `Đã thêm "${record.title}" vào hàng đợi chờ phê duyệt.`,
    });
  };

  const handleImportCandidateFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseAdminCandidateImport(text, file.name);
      if (parsed.records.length === 0) {
        setNotice({
          type: 'error',
          message: `Không có nguồn hợp lệ trong "${file.name}" (đã chặn ${parsed.blockedCount} mục vi phạm, bỏ qua ${parsed.invalidCount} mục lỗi).`,
        });
      } else {
        setSources((prev) => {
          const existingUrls = new Set(prev.map((s) => s.streamUrl));
          const uniqueNew = parsed.records.filter((r) => !existingUrls.has(r.streamUrl));
          return [...uniqueNew, ...prev];
        });
        const note =
          parsed.blockedCount > 0
            ? ` (đã tự động chặn ${parsed.blockedCount} mục vi phạm an toàn)`
            : '';
        setNotice({
          type: 'success',
          message: `Đã đưa ${parsed.records.length} nguồn từ "${file.name}" vào hàng đợi chờ phê duyệt${note}.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Không thể đọc tệp nguồn.',
      });
    } finally {
      event.target.value = '';
    }
  };

  const handleApprove = (record: AdminSourceRecord) => {
    setSources((prev) => setAdminSourceStatus(prev, record.id, 'approved'));
    setNotice({
      type: 'success',
      message: `Đã phê duyệt "${record.title}" — nguồn đã sẵn sàng trên trang chủ.`,
    });
  };

  const handleReject = (record: AdminSourceRecord) => {
    setSources((prev) => setAdminSourceStatus(prev, record.id, 'rejected'));
    setNotice({
      type: 'success',
      message: `Đã từ chối nguồn "${record.title}".`,
    });
  };

  const handleDelete = (record: AdminSourceRecord) => {
    setSources((prev) => removeAdminSource(prev, record.id));
    setNotice({
      type: 'success',
      message: `Đã xóa nguồn "${record.title}" khỏi danh sách quản trị.`,
    });
  };

  const handleApproveAll = () => {
    setSources((prev) => approveAllPendingSources(prev));
    setNotice({
      type: 'success',
      message: `Đã phê duyệt toàn bộ ${counts.pending} nguồn đang chờ.`,
    });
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
      <div className="mx-auto min-h-dvh w-full max-w-[420px] border-x border-white/[0.12] bg-black pb-12">
        <header className="vercel-bar sticky top-0 z-30 border-b border-white/[0.12]">
          <div className="flex h-12 items-center justify-between gap-3 px-4">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-4 w-4 text-white shrink-0" aria-hidden="true" />
              <span className="font-display text-base font-bold tracking-tight text-white truncate">
                KinoStream Admin
              </span>
            </div>

            <a
              href={resolveAppUrl('/')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-none border border-white/[0.16] bg-black px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-white/40 hover:text-white whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Trang chủ</span>
            </a>
            <a
              href={resolveAppUrl('/stripcash.html')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-none border border-white/[0.16] bg-black px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-white/40 hover:text-white whitespace-nowrap shrink-0"
            >
              <span>Stripcash Hub</span>
            </a>
          </div>
        </header>

        <main className="space-y-4 px-4 pt-4">
          {/* Overview */}
          <section aria-label="Tổng quan quản trị" className="space-y-3">
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">
                Phê duyệt nguồn & URL
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                Kiểm duyệt nguồn tích hợp hoặc nhập trực tiếp URL HLS/MP4 để phát thử ngay.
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
            aria-label="Nhập URL phát video trực tiếp"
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

            <form onSubmit={handlePlayDirectUrl} className="space-y-3">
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
                <label htmlFor="direct-stream-title" className="block text-xs font-medium text-zinc-300 mb-1">
                  Tiêu đề hiển thị
                </label>
                <input
                  id="direct-stream-title"
                  type="text"
                  value={directTitle}
                  onChange={(e) => setDirectTitle(e.target.value)}
                  placeholder="Ví dụ: Luồng sự kiện trực tiếp"
                  className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 text-base text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="direct-stream-category" className="block text-xs font-medium text-zinc-300 mb-1">
                    Thể loại
                  </label>
                  <select
                    id="direct-stream-category"
                    value={directCategory}
                    onChange={(e) => setDirectCategory(e.target.value as Exclude<MediaCategory, 'all'>)}
                    className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 text-xs text-white focus:border-white focus:outline-none"
                  >
                    <option value="cinema">Điện ảnh</option>
                    <option value="documentary">Tài liệu</option>
                    <option value="music">Âm nhạc</option>
                    <option value="sports">Thể thao</option>
                    <option value="culture">Văn hóa</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="direct-stream-resolution" className="block text-xs font-medium text-zinc-300 mb-1">
                    Độ phân giải
                  </label>
                  <select
                    id="direct-stream-resolution"
                    value={directResolution}
                    onChange={(e) => setDirectResolution(e.target.value as StreamQuality)}
                    className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 text-xs text-white focus:border-white focus:outline-none"
                  >
                    <option value="1080p">1080p</option>
                    <option value="720p">720p</option>
                    <option value="480p">480p</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Phát trực tiếp ngay</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddDirectSource('pending')}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-none border border-white/[0.16] bg-black px-3 py-2 text-xs font-medium text-white hover:border-white/40 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5 text-amber-400" />
                    <span>Gửi chờ duyệt</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddDirectSource('approved')}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-none border border-emerald-500/40 bg-emerald-600/20 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Duyệt & Xuất bản</span>
                  </button>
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
                  const tag = inferStreamTag(src.streamUrl);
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
                            {tag} · {src.resolution}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-display text-base font-semibold text-white line-clamp-1">
                            {src.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-zinc-400 line-clamp-2">{src.description}</p>
                        </div>

                        <div className="border border-white/[0.1] bg-black px-2.5 py-2 font-mono text-[11px] text-zinc-300 truncate" title={src.streamUrl}>
                          {src.streamUrl}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.1]">
                        <button
                          type="button"
                          onClick={() => setActiveVideo(adminSourceToMediaItem(src))}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-none bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>Phát thử</span>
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
                  );
                })}
              </div>
            )}
          </section>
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
