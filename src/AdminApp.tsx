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
    <div className="min-h-screen bg-[#161618] text-zinc-100 pb-14">
      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#161618]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <ShieldCheck className="h-5 w-5 text-rose-500 shrink-0" aria-hidden="true" />
            <div className="flex items-baseline gap-2.5 min-w-0">
              <span className="font-display text-lg font-bold tracking-tight text-white truncate">
                KinoStream Admin
              </span>
              <span className="hidden sm:inline font-mono text-xs uppercase tracking-wider text-rose-400">
                Quản trị nguồn phát
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-none border border-white/15 bg-[#1E1E22] px-4 py-2 text-xs font-semibold text-zinc-100 transition-colors hover:bg-[#27272D] whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Về trang chủ</span>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-4 pt-6 sm:px-6 lg:px-8">
        {/* Page Heading & Overview Counts */}
        <section aria-label="Tổng quan quản trị" className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Quản trị & Phê duyệt nguồn tích hợp
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Kiểm duyệt các nguồn video tích hợp trước khi xuất bản ra trang chủ, hoặc nhập trực tiếp URL HLS/MP4 để phát thử ngay.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 shrink-0">
            <div className="border border-white/10 bg-[#1E1E22] px-4 py-2.5">
              <p className="text-[11px] text-zinc-400">Tổng nguồn</p>
              <p className="font-mono text-lg font-semibold text-white tabular-nums">{counts.total}</p>
            </div>
            <div className="border border-amber-500/25 bg-[#1E1E22] px-4 py-2.5">
              <p className="text-[11px] text-amber-300">Chờ duyệt</p>
              <p className="font-mono text-lg font-semibold text-amber-300 tabular-nums">{counts.pending}</p>
            </div>
            <div className="border border-emerald-500/25 bg-[#1E1E22] px-4 py-2.5">
              <p className="text-[11px] text-emerald-300">Đã duyệt</p>
              <p className="font-mono text-lg font-semibold text-emerald-300 tabular-nums">{counts.approved}</p>
            </div>
            <div className="border border-rose-500/25 bg-[#1E1E22] px-4 py-2.5">
              <p className="text-[11px] text-rose-300">Từ chối</p>
              <p className="font-mono text-lg font-semibold text-rose-300 tabular-nums">{counts.rejected}</p>
            </div>
          </div>
        </section>

        {/* Feedback Status Banner */}
        {notice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 border px-4 py-3 text-xs sm:text-sm ${
              notice.type === 'error'
                ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                : 'border-emerald-500/35 bg-emerald-950/25 text-zinc-100'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Đóng thông báo"
              className="rounded-none p-1 text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Section 1: Direct Video Stream URL Player & Publisher */}
        <section
          aria-label="Nhập URL phát video trực tiếp"
          className="border border-white/10 bg-[#1E1E22] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
                <Link2 className="h-4 w-4 text-rose-400" aria-hidden="true" />
                <span>Nhập URL phát video trực tiếp</span>
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Hỗ trợ liên kết trực tiếp <span className="font-mono text-zinc-300">.m3u8</span> (HLS),{' '}
                <span className="font-mono text-zinc-300">.mp4</span>, <span className="font-mono text-zinc-300">.webm</span>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {DIRECT_URL_SAMPLES.map((sample) => (
                <button
                  key={sample.url}
                  type="button"
                  onClick={() => {
                    setDirectUrl(sample.url);
                    setDirectTitle(sample.title);
                    setDirectCategory(sample.category);
                  }}
                  className="min-h-[36px] rounded-none border border-white/15 bg-[#161618] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[#27272D] whitespace-nowrap"
                >
                  Mẫu: {sample.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handlePlayDirectUrl} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <label htmlFor="direct-stream-url" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  URL luồng phát video *
                </label>
                <input
                  id="direct-stream-url"
                  type="url"
                  value={directUrl}
                  onChange={(e) => setDirectUrl(e.target.value)}
                  placeholder="https://example.com/live/stream.m3u8"
                  className="min-h-[44px] w-full rounded-none border border-white/15 bg-[#141417] px-3.5 font-mono text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="direct-stream-title" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Tiêu đề hiển thị
                </label>
                <input
                  id="direct-stream-title"
                  type="text"
                  value={directTitle}
                  onChange={(e) => setDirectTitle(e.target.value)}
                  placeholder="Ví dụ: Luồng sự kiện trực tiếp"
                  className="min-h-[44px] w-full rounded-none border border-white/15 bg-[#141417] px-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="direct-stream-category" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Thể loại
                </label>
                <select
                  id="direct-stream-category"
                  value={directCategory}
                  onChange={(e) => setDirectCategory(e.target.value as Exclude<MediaCategory, 'all'>)}
                  className="min-h-[44px] w-full rounded-none border border-white/15 bg-[#141417] px-3 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                >
                  <option value="cinema">Điện ảnh</option>
                  <option value="documentary">Tài liệu</option>
                  <option value="music">Âm nhạc</option>
                  <option value="sports">Thể thao</option>
                  <option value="culture">Văn hóa</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="direct-stream-resolution" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Độ phân giải
                </label>
                <select
                  id="direct-stream-resolution"
                  value={directResolution}
                  onChange={(e) => setDirectResolution(e.target.value as StreamQuality)}
                  className="min-h-[44px] w-full rounded-none border border-white/15 bg-[#141417] px-3 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                >
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="480p">480p</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none bg-rose-600 px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Phát trực tiếp ngay</span>
              </button>

              <button
                type="button"
                onClick={() => handleAddDirectSource('pending')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/15 bg-[#161618] px-4 py-2 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-[#27272D] whitespace-nowrap"
              >
                <Plus className="h-4 w-4 text-amber-400" />
                <span>Gửi chờ phê duyệt</span>
              </button>

              <button
                type="button"
                onClick={() => handleAddDirectSource('approved')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-emerald-500/40 bg-emerald-600/20 px-4 py-2 text-xs sm:text-sm font-medium text-emerald-200 hover:bg-emerald-600/30 whitespace-nowrap"
              >
                <Check className="h-4 w-4 text-emerald-400" />
                <span>Duyệt & Xuất bản ngay</span>
              </button>
            </div>
          </form>
        </section>

        {/* Section 2: Moderation & Approval Queue */}
        <section aria-label="Danh sách phê duyệt nguồn tích hợp" className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 max-w-md">
              <label htmlFor="admin-source-search" className="sr-only">
                Tìm kiếm nguồn theo tên hoặc URL
              </label>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                id="admin-source-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nguồn tích hợp theo tiêu đề, URL..."
                className="min-h-[44px] w-full rounded-none border border-white/10 bg-[#1E1E22] pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                className="inline-flex min-h-[44px] items-center gap-2 rounded-none border border-white/15 bg-[#1E1E22] px-4 py-2 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-[#27272D] whitespace-nowrap"
              >
                <Upload className="h-4 w-4 text-rose-400" />
                <span>Nạp tệp nguồn (JSON / M3U)</span>
              </button>

              {counts.pending > 0 && (
                <button
                  type="button"
                  onClick={handleApproveAll}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-none bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Check className="h-4 w-4" />
                  <span>Phê duyệt tất cả ({counts.pending})</span>
                </button>
              )}
            </div>
          </div>

          <div role="tablist" aria-label="Lọc trạng thái phê duyệt" className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                {id: 'all', label: `Tất cả (${counts.total})`},
                {id: 'pending', label: `Chờ duyệt (${counts.pending})`},
                {id: 'approved', label: `Đã duyệt (${counts.approved})`},
                {id: 'rejected', label: `Đã từ chối (${counts.rejected})`},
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
                  className={`min-h-[40px] rounded-none px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'bg-[#1E1E22] text-zinc-300 hover:bg-[#27272D] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {filteredSources.length === 0 ? (
            <div className="border border-white/10 bg-[#1E1E22] px-6 py-12 text-center">
              <p className="font-display text-base font-semibold text-zinc-100">
                Không có nguồn nào trong trạng thái này
              </p>
              <p className="mt-1 text-sm text-zinc-400">
                Bạn có thể nhập URL trực tiếp ở trên hoặc nạp thêm tệp JSON / M3U để kiểm duyệt.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredSources.map((src) => {
                const badge = STATUS_BADGE[src.status];
                const tag = inferStreamTag(src.streamUrl);
                return (
                  <article
                    key={src.id}
                    className="flex flex-col justify-between gap-4 rounded-none border border-white/10 bg-[#1E1E22] p-4 sm:p-5"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`border px-2.5 py-0.5 font-mono text-[11px] font-medium ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {tag} · {src.resolution} · {src.origin}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-display text-base font-semibold text-white line-clamp-1">
                          {src.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-zinc-400 line-clamp-2">{src.description}</p>
                      </div>

                      <div className="border border-white/8 bg-[#141417] px-3 py-2 font-mono text-xs text-zinc-300 truncate" title={src.streamUrl}>
                        {src.streamUrl}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/8">
                      <button
                        type="button"
                        onClick={() => setActiveVideo(adminSourceToMediaItem(src))}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-none bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Phát thử</span>
                      </button>

                      {src.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleApprove(src)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-none border border-emerald-500/40 bg-emerald-600/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Phê duyệt</span>
                        </button>
                      )}

                      {src.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => handleReject(src)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-none border border-white/15 bg-[#161618] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[#27272D] whitespace-nowrap"
                        >
                          <XCircle className="h-3.5 w-3.5 text-rose-400" />
                          <span>Từ chối</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(src)}
                        aria-label={`Xóa nguồn ${src.title}`}
                        className="ml-auto inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-none border border-white/10 bg-[#161618] px-2.5 text-zinc-400 hover:bg-rose-950/50 hover:text-rose-300"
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
    </div>
  );
}
