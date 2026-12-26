import {ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, Check, CheckCircle2, Link2, Play, Search, ShieldCheck, Trash2, Upload, X, XCircle} from 'lucide-react';
import {Analytics} from '@vercel/analytics/react';
import {SpeedInsights} from '@vercel/speed-insights/react';
import {VideoPlayerModal} from './components/VideoPlayerModal';
import {
  AdminSourceRecord, AdminSourceStatus, DIRECT_URL_SAMPLES, adminSourceToMediaItem,
  createDirectStreamSource, inferStreamTag, parseAdminCandidateImport, probeDirectStreamUrl,
  normalizeAdminMetadata, resolveAdminPlaybackUrl, resolveAdminPosterCandidates, resolveAdminPosterUrl,
} from './utils/adminSources';
import {MediaCategory, MediaItem, StreamQuality, toggleSavedId} from './utils/mediaCatalog';
import {resolveAppUrl} from './utils/assetUrl';

type FilterTab = 'all' | AdminSourceStatus;
type AdminPage = 'overview' | 'review' | 'posters';
type TelegramQueueRecord = {id:string;title:string;description?:string;duration_seconds?:number|null;thumbnail_url?:string|null;playback_url?:string|null;playback_type?:string|null;moderation_status:string;rights_status:string;ingest_status:string;telegram_post_url?:string|null;caption_text?:string;message_date?:string|null;source_label?:string;release_year?:number|null};
type TelegramPhotoCandidate = {id:string;telegram_post_url:string;caption_text?:string;message_date?:string|null;thumbnail_url?:string|null;source_label?:string};

const normalizedEvidenceUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || !host || url.username || url.password ||
        ['localhost', 'test', 'invalid', 'example'].includes(host) ||
        host.endsWith('.localhost') || host.endsWith('.local') ||
        host.endsWith('.test') || host.endsWith('.invalid') || host.endsWith('.example') ||
        ['example.com', 'example.org', 'example.net'].some((domain) => host === domain || host.endsWith('.' + domain))) return null;
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key) || ['fbclid', 'gclid', 'msclkid'].includes(key.toLowerCase())) url.searchParams.delete(key);
    url.searchParams.sort();
    const query = url.searchParams.toString();
    return url.origin.toLowerCase() + pathname + (query ? '?' + query : '');
  } catch { return null; }
};
const meaningfulRightsValue = (value: unknown, min = 2, max = 3000): boolean => {
  if (typeof value !== 'string') return false;
  const clean = value.trim();
  return clean.length >= min && clean.length <= max &&
    !['18', 'ok', 'n/a', 'na', 'none', 'unknown', 'test', 'tbd', 'pending', 'verified', 'null', '-'].includes(clean.toLowerCase());
};

const SAVED_STORAGE_KEY = 'kinostream_saved_ids_v1';
const LEGACY_API_TOKEN_STORAGE_KEY = 'kinostream_hgxxx_admin_token_v1';

function publicationGuidance(reason: string): string {
  const text = reason.toLowerCase();
  if (text.includes('quyền phân phối')) return 'Bổ sung hồ sơ quyền phân phối hoặc giấy phép sử dụng hợp lệ, rồi cập nhật trạng thái xác minh trên nguồn dữ liệu.';
  if (text.includes('người trưởng thành')) return 'Bổ sung kết quả xác minh độ tuổi của người xuất hiện trong video từ hồ sơ hợp lệ; không tự đánh dấu khi chưa có căn cứ.';
  if (text.includes('sự đồng ý')) return 'Bổ sung hồ sơ đồng ý sử dụng/phát hành của người liên quan và liên kết hồ sơ vào bản ghi video.';
  if (text.includes('an toàn nội dung')) return 'Mở video để rà soát nội dung, ghi kết quả kiểm duyệt an toàn và cập nhật safety_status phù hợp.';
  if (text.includes('biên bản xác nhận')) return 'Tạo biên bản kiểm duyệt có người duyệt, thời điểm, mã nhật ký và các mục xác nhận; kiểm tra lại bản ghi rights/review.';
  if (text.includes('trạng thái xuất bản')) return 'Sau khi hoàn tất các điều kiện bắt buộc, cập nhật publication_status thành public/published qua API quản trị.';
  if (text.includes('nguồn phát vod')) return 'Thêm URL phát VOD trực tiếp HTTPS (MP4/HLS), kiểm tra URL trả về media thật; không dùng trang trung gian hoặc luồng Live.';
  if (text.includes('ảnh bìa')) return 'Nhập URL ảnh bìa HTTPS trực tiếp, mở được ảnh thật; bấm “Lưu ảnh bìa” rồi tải lại danh sách để kiểm tra.';
  if (text.includes('live')) return 'Thay bằng nguồn VOD đã ghi hình hợp lệ. Nguồn phát trực tiếp không được đưa vào danh mục VOD.';
  return 'Mở chi tiết nguồn, bổ sung dữ liệu còn thiếu và tải lại danh sách để hệ thống kiểm tra lại.';
}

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
  const [telegramMedia, setTelegramMedia] = useState<TelegramQueueRecord[]>([]);
  const [telegramAssets, setTelegramAssets] = useState<TelegramPhotoCandidate[]>([]);
  const [telegramPage, setTelegramPage] = useState(0);
  const autoUrlSyncRef = useRef(new Set<string>());
  const csnSeedAttemptedRef = useRef(false);
  const [auditEntries, setAuditEntries] = useState<Array<Record<string, any>>>([]);
  const [password, setPassword] = useState('');
  const [isApiConnected, setIsApiConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const [connection, setConnection] = useState(() => new AbortController());
  const {signal} = connection;
  const apiRequest = async (path: string, init: RequestInit = {}) => {
    signal.throwIfAborted();
    const response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      signal,
      headers: {'content-type': 'application/json'},
    });
    signal.throwIfAborted();
    if (response.status === 401 && path.startsWith('/api/admin/')) {
      connection.abort();
      setConnection(new AbortController());
      setIsConnecting(false);
      setIsApiConnected(false);
      setSources([]);
      setActiveVideo(null);
    }
    const payload = await response.json().catch(() => ({}));
    signal.throwIfAborted();
    if (!response.ok) throw new Error(payload.message || payload.error || ('HGXXX API ' + response.status));
    return payload;
  };
  const reloadSources = async () => {
    const pageSize = 500;
    let firstPage = await apiRequest('/api/admin/video-sources?limit=' + pageSize + '&offset=0');
    let sourceItems: any[] = [...(firstPage.items || [])];
    // The Csn inventory contains 107 pages but only one direct MP4 URL.
    // Stage that single media candidate once; never import the 106 landing pages.
    const csnPlaybackUrl = 'https://d391me9s8n5j5s.cloudfront.net/uploads/20260325/69c2bb3fc41e87.07746873-性界大战1.mp4';
    const csnSourcePage = 'https://gaosthkky.com/game/detail/285?channel=spj1039';
    if (!csnSeedAttemptedRef.current) {
      csnSeedAttemptedRef.current = true;
      const alreadyImported = sourceItems.some((item) =>
        item.external_id === '51fuli-csn-19' ||
        (item.title === '性界大战' && (item.playback_url === csnPlaybackUrl || item.stream_url === csnPlaybackUrl))
      );
      if (!alreadyImported) {
        try {
          await apiRequest('/api/admin/video-sources/import', {
            method: 'POST',
            body: JSON.stringify({
              provider: '51福利导航 Csn',
              records: [{
                external_id: '51fuli-csn-19',
                title: '性界大战',
                description: 'Ứng viên MP4 trực tiếp duy nhất trong danh sách Csn. URL trang nguồn chỉ dùng làm nguồn gốc, không dùng để phát. Thiếu ảnh bìa HTTPS và toàn bộ bằng chứng xác minh nên giữ riêng tư, chờ bổ sung.',
                category: 'cinema',
                source_url: csnSourcePage,
                playback_url: csnPlaybackUrl,
                stream_url: csnPlaybackUrl,
                stream_type: 'MP4',
                metadata: {
                  origin: '51福利导航 · Csn',
                  imported_from: 'nguon-video-51fuli-Csn.csv',
                  source_page_url: csnSourcePage,
                  rights_status: 'pending_review',
                  publication_status: 'hidden',
                  distribution_rights_verified: false,
                  age_verified: false,
                  consent_verified: false,
                  safety_status: 'PENDING_REVIEW',
                },
              }],
            }),
          });
          firstPage = await apiRequest('/api/admin/video-sources?limit=' + pageSize + '&offset=0');
          sourceItems = [...(firstPage.items || [])];
        } catch (error) {
          console.warn('Could not stage the single direct Csn VOD candidate', error);
        }
      }
    }
    const totalSources = Number(firstPage.total || sourceItems.length);
    for (let offset = pageSize; offset < totalSources; offset += pageSize) {
      const page = await apiRequest('/api/admin/video-sources?limit=' + pageSize + '&offset=' + offset);
      sourceItems.push(...(page.items || []));
    }
    signal.throwIfAborted();
    const mappedSources = sourceItems.map((item: any): AdminSourceRecord => {
      const safeMetadata = normalizeAdminMetadata(item.metadata, item.metadata_json);
      const streamUrl = resolveAdminPlaybackUrl(item, safeMetadata);
      const posterCandidates = resolveAdminPosterCandidates(item, safeMetadata);
      const thumbnailUrl = posterCandidates[0] || resolveAdminPosterUrl(item, safeMetadata);
      const value = (key: string) => item[key] ?? safeMetadata?.[key];
      const blockers: string[] = [];
      const rightsStatus = String(value('rights_status') || '').toLowerCase();
      if (!['approved', 'cleared', 'licensed', 'verified'].includes(rightsStatus)) blockers.push('Quyền phân phối chưa được xác minh');
      // Publication is the result of bulk approval, not a prerequisite for entering the approval batch.
      for (const key of ['distribution_rights_verified', 'age_verified', 'consent_verified']) {
        if (value(key) !== true) blockers.push(key === 'distribution_rights_verified' ? 'Thiếu xác minh quyền phân phối' : key === 'age_verified' ? 'Thiếu xác minh người trưởng thành' : 'Thiếu xác minh sự đồng ý');
      }
      const method = value('verification_method');
      const attestationId = value('verification_attestation_id');
      const evidenceRefs = ['distribution_evidence_ref', 'age_evidence_ref', 'consent_evidence_ref'].map(value);
      const normalizedEvidenceRefs = evidenceRefs.map(normalizedEvidenceUrl);
      const sourceAndPosterRefs = [value('source_url') || value('source_page_url'), item.thumbnail_url || safeMetadata?.thumbnail_url].map(normalizedEvidenceUrl).filter(Boolean);
      const independentEvidence = normalizedEvidenceRefs.every((ref): ref is string => Boolean(ref)) &&
        new Set(normalizedEvidenceRefs).size === 3 &&
        !normalizedEvidenceRefs.some((ref) => sourceAndPosterRefs.includes(ref));
      const rightsHolder = value('rights_holder');
      const licenseReference = value('license_reference');
      const safetyReviewNote = value('safety_review_note') || value('safety_review_notes');
      if (!meaningfulRightsValue(rightsHolder, 2, 300)) blockers.push('Thiếu chủ thể quyền hợp lệ');
      if (!meaningfulRightsValue(licenseReference, 3, 300)) blockers.push('Thiếu mã giấy phép hợp lệ');
      if (!meaningfulRightsValue(safetyReviewNote, 12, 3000)) blockers.push('Thiếu ghi chú kiểm duyệt an toàn');
      if (!independentEvidence) blockers.push('Thiếu 3 liên kết HTTPS bằng chứng độc lập');
      const validUntil = Date.parse(String(value('valid_until') || ''));
      const manual = value('manual_attestation') && typeof value('manual_attestation') === 'object'
        ? value('manual_attestation') as Record<string, unknown> : {};
      const serverAttested = method === 'server_evidence_verifier' &&
        independentEvidence &&
        typeof attestationId === 'string' && Boolean(attestationId.trim()) &&
        Number.isFinite(validUntil) && validUntil > Date.now();
      const adminAttested = method === 'manual_admin_attestation' &&
        ['distribution_rights', 'adult_age', 'informed_consent', 'content_safety'].every((key) => manual[key] === true) &&
        typeof manual.audit_id === 'string' && Boolean(manual.audit_id.trim()) &&
        typeof manual.reviewer_id === 'string' && Boolean(manual.reviewer_id.trim()) &&
        typeof manual.reviewed_at === 'string' && Boolean(manual.reviewed_at.trim()) &&
        independentEvidence &&
        typeof attestationId === 'string' && Boolean(attestationId.trim()) &&
        Number.isFinite(validUntil) && validUntil > Date.now();
      if (!serverAttested && !adminAttested) blockers.push('Thiếu biên bản xác nhận kiểm duyệt hợp lệ');
      const safety = String(value('safety_status') || value('safety_classification') || '').toUpperCase();
      if (!['SAFE', 'APPROVED', 'CLEARED', 'LOW_RISK', 'ADMIN_REVIEWED_SAFE'].includes(safety)) blockers.push('Chưa xác nhận an toàn nội dung');
      if (!streamUrl || !/^https:\/\//i.test(streamUrl)) blockers.push('Thiếu nguồn phát VOD HTTPS hợp lệ');
      if (!thumbnailUrl || !/^https:\/\//i.test(thumbnailUrl)) blockers.push('Thiếu ảnh bìa HTTPS hợp lệ');
      return {
        id: item.id, title: item.title, subtitle: item.stream_type || (streamUrl ? 'Nguồn ' + item.provider : 'Metadata · chưa có URL phát'),
        sourcePageUrl: String(value('source_url') || value('source_page_url') || ''),
        description: item.description || '', category: ['cinema','documentary','music','sports','culture'].includes(item.category) ? item.category : 'cinema',
        categoryLabel: item.category || 'Chờ phân loại',
        streamUrl,
        thumbnailUrl,
        posterCandidates,
        publicationBlockers: blockers,
        storedThumbnailUrl: typeof item.thumbnail_url === 'string' ? item.thumbnail_url : '',
        autoPosterNeedsSave: posterCandidates.length > 0,
        autoPlaybackNeedsSave: (!item.playback_url || !item.stream_url) && Boolean(streamUrl),
        isLive: [safeMetadata?.is_live, safeMetadata?.isLive, safeMetadata?.live, safeMetadata?.is_live_stream, safeMetadata?.isLiveStream, safeMetadata?.live_enabled].some((value) => value === true || value === 1 || value === 'true' || value === '1'),
        resolution: safeMetadata?.resolution === '720p' || safeMetadata?.resolution === '480p' ? safeMetadata.resolution : '1080p',
        durationSec: 0, origin: item.provider,
        status: item.status === 'rejected' || item.status === 'blocked' ? 'rejected' : item.status === 'approved' && blockers.length === 0 ? 'approved' : 'pending',
        createdAt: item.created_at,
      };
    });
    setSources(mappedSources);
    // Automatically create one idempotent remediation request for every pending
    // source with blockers. The backend deduplicates identical blocker sets.
    void Promise.all(mappedSources
      .filter((record) => (record.status === 'pending' || record.status === 'approved') && (record.publicationBlockers?.length ?? 0) > 0)
      .map(async (record) => {
        const blockers = [...(record.publicationBlockers || [])].sort();
        const reason = 'Yêu cầu bổ sung tự động cho video "' + record.title +
          '". Các điều kiện còn thiếu: ' + blockers.join('; ') +
          '. Vui lòng cập nhật dữ liệu và bằng chứng hợp lệ trên nguồn quản lý; không tự xác nhận thay.';
        try {
          const result = await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/review', {
            method: 'PATCH',
            body: JSON.stringify({action: 'request_changes', reason}),
          });
          if (!signal.aborted) setApprovalFeedback((current) => ({
            ...current,
            [record.id]: result.notification_sent
              ? 'Đã gửi yêu cầu bổ sung qua Telegram và lưu biên nhận gửi.'
              : result.delivery_status === 'awaiting_contact'
                ? 'Đã lập yêu cầu bổ sung, nhưng nguồn video chưa có địa chỉ Telegram của người phụ trách nên chưa thể gửi ra ngoài.'
                : result.delivery_status === 'awaiting_bot'
                  ? 'Đã lập yêu cầu bổ sung; Bot Telegram chưa được cấu hình để gửi thông báo.'
                  : result.delivery_status === 'failed'
                    ? 'Đã lưu yêu cầu bổ sung nhưng gửi Telegram thất bại: ' + (result.delivery_error || 'lỗi không xác định')
                    : result.request_created
                      ? 'Đã ghi yêu cầu bổ sung, nhưng backend chưa xác nhận gửi thông báo ra ngoài.'
                      : 'Yêu cầu bổ sung đã có trước đó; hệ thống đang chờ dữ liệu cập nhật.',
          }));
        } catch (error) {
          if (!signal.aborted) setApprovalFeedback((current) => ({
            ...current,
            [record.id]: 'Chưa tạo được yêu cầu bổ sung tự động: ' +
              (error instanceof Error ? error.message : 'request_failed'),
          }));
        }
      }));
    const [telegramPayload, photoPayload] = await Promise.all([
      apiRequest('/api/telegram/media').catch(() => ({items: []})),
      apiRequest('/api/telegram/history/assets').catch(() => ({items: []})),
    ]);
    setTelegramMedia(Array.isArray(telegramPayload.items) ? telegramPayload.items as TelegramQueueRecord[] : []);
    setTelegramAssets(Array.isArray(photoPayload.items) ? photoPayload.items as TelegramPhotoCandidate[] : []);
    const autoCandidates = mappedSources.filter((record) =>
      record.status === 'pending' && !record.isLive &&
      !/\\b(live|livestream)\\b|trực tiếp|phát trực tiếp/i.test(record.title) &&
      (record.autoPosterNeedsSave || record.autoPlaybackNeedsSave)
    );
    void (async () => {
      for (let offset = 0; offset < autoCandidates.length; offset += 4) {
        const batch = autoCandidates.slice(offset, offset + 4);
        await Promise.all(batch.map(async (record) => {
          if (autoUrlSyncRef.current.has(record.id)) return;
          autoUrlSyncRef.current.add(record.id);
          try {
            const payload: Record<string, string> = {};
            if (record.autoPlaybackNeedsSave && record.streamUrl.startsWith('https://')) {
              payload.playback_url = record.streamUrl;
              payload.stream_url = record.streamUrl;
            }
            if (record.autoPosterNeedsSave && record.thumbnailUrl?.startsWith('https://')) {
              const imageLoaded = await new Promise<boolean>((resolve) => {
                const image = new Image();
                image.onload = () => resolve(true);
                image.onerror = () => resolve(false);
                image.src = record.thumbnailUrl as string;
              });
              if (imageLoaded) payload.thumbnail_url = record.thumbnailUrl;
            }
            if (record.autoPosterNeedsSave && record.posterCandidates?.length) {
              for (const candidate of record.posterCandidates) {
                const imageLoaded = await new Promise<boolean>((resolve) => {
                  const image = new Image();
                  image.onload = () => resolve(true);
                  image.onerror = () => resolve(false);
                  image.src = adminPosterSrc(candidate);
                });
                if (imageLoaded) {
                  if (candidate !== record.storedThumbnailUrl) payload.thumbnail_url = candidate;
                  break;
                }
              }
            }
            if (Object.keys(payload).length) {
              await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id), {
                method: 'PATCH',
                body: JSON.stringify({
                  ...payload,
                  reason: 'Admin auto-attached resolved HTTPS VOD media URLs after metadata and image validation.',
                }),
              });
              setSources((current) => current.map((item) => item.id === record.id
                ? {...item, autoPosterNeedsSave: false, autoPlaybackNeedsSave: false}
                : item));
            }
          } catch (error) {
            if (!signal.aborted) console.warn('Automatic media URL attachment failed for source', record.id, error);
          } finally {
            autoUrlSyncRef.current.delete(record.id);
          }
        }));
      }
    })();
    const audit = await apiRequest('/api/admin/video-sources/audit').catch(() => ({items: []}));
    setAuditEntries(Array.isArray(audit.items) ? audit.items : []);
  };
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

  const [vodFile, setVodFile] = useState<File | null>(null);
  const [vodTitle, setVodTitle] = useState('');
  const [vodUploading, setVodUploading] = useState(false);
  const [vodProgress, setVodProgress] = useState(0);
  const [vodProcessingStatus, setVodProcessingStatus] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [directTitle, setDirectTitle] = useState('');
  const [directPosterUrl, setDirectPosterUrl] = useState('');
  const [posterUrls, setPosterUrls] = useState<Record<string, string>>({});
  const [playbackUrls, setPlaybackUrls] = useState<Record<string, string>>({});
  const [rightsEvidence, setRightsEvidence] = useState<Record<string, {distribution: string; age: string; consent: string; rightsHolder: string; licenseReference: string}>>({});
  const [manualChecks, setManualChecks] = useState<Record<string, {distribution_rights: boolean; adult_age: boolean; informed_consent: boolean; content_safety: boolean}>>({});
  const [safetyNotes, setSafetyNotes] = useState<Record<string, string>>({});
  const [recordActionBusy, setRecordActionBusy] = useState<Record<string, boolean>>({});
  const [posterSavingId, setPosterSavingId] = useState<string | null>(null);
  const [posterImageErrors, setPosterImageErrors] = useState<Record<string, boolean>>({});
  const [directCategory, setDirectCategory] = useState<Exclude<MediaCategory, 'all'>>('cinema');
  const [directResolution, setDirectResolution] = useState<StreamQuality>('1080p');
  const [directChecking, setDirectChecking] = useState(false);
  const directCheckingRef = useRef(false);
  const [notice, setNotice] = useState<{type: 'success' | 'error'; message: string} | null>(null);

  useEffect(() => {
    if (!isApiConnected) return;
    const refreshId = window.setInterval(() => {
      void reloadSources().catch(() => undefined);
    }, 60_000);
    return () => window.clearInterval(refreshId);
  }, [isApiConnected, connection]);

  useEffect(() => {
    // Discard both plaintext and encrypted credentials from older releases.
    try { window.localStorage.removeItem(LEGACY_API_TOKEN_STORAGE_KEY); } catch { /* storage may be unavailable */ }
    let active = true;
    void (async () => {
      try {
        const session = await apiRequest('/api/session');
        if (active && session.authenticated) {
          setIsApiConnected(true);
          await reloadSources();
        }
      } catch (error) {
        if (active) setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể khôi phục phiên quản trị.'});
      } finally {
        if (active) setIsConnecting(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    if (!password || isConnecting || isApiConnected) return;
    setIsConnecting(true);
    try {
      await apiRequest('/api/session/login', {method: 'POST', body: JSON.stringify({password})});
      setPassword('');
      setIsApiConnected(true);
      await reloadSources();
      setNotice({type: 'success', message: 'Đã kết nối phiên quản trị HGXXX Preview.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể đăng nhập.'});
    } finally {
      setIsConnecting(false);
    }
  };

  const handleLogout = async () => {
    if (!isApiConnected || isConnecting) return;
    if (!window.confirm('Bạn có chắc muốn đăng xuất khỏi phiên quản trị?')) return;
    setIsConnecting(true);
    try {
      await apiRequest('/api/session/logout', {method: 'POST'});
      connection.abort();
      setConnection(new AbortController());
      setPassword('');
      setIsApiConnected(false);
      setSources([]);
      setActiveVideo(null);
      setNotice({type: 'success', message: 'Đã đăng xuất khỏi phiên quản trị.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể đăng xuất.'});
    } finally {
      setIsConnecting(false);
    }
  };

  const [adminPage, setAdminPage] = useState<AdminPage>('review');
  const [posterCandidateIndex, setPosterCandidateIndex] = useState<Record<string, number>>({});
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({done: 0, total: 0});
  const [approvalFeedback, setApprovalFeedback] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds));
    } catch {
      // Ignore
    }
  }, [savedIds]);

  const isLiveSourceRecord = (item: AdminSourceRecord) =>
    Boolean(item.isLive) || /\b(live|livestream)\b|trực tiếp|phát trực tiếp/i.test([item.title, item.streamUrl, item.origin].join(' ')) ||
    /\/live-bvc\/|\/live\//i.test(item.streamUrl || '');

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const s of sources) {
      if (isLiveSourceRecord(s)) continue;
      if (s.status === 'pending') pending += 1;
      else if (s.status === 'approved') approved += 1;
      else rejected += 1;
    }
    return {total: sources.length, pending, approved, rejected};
  }, [sources]);

  const filteredSources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sources.filter((item) => {
      if (isLiveSourceRecord(item)) return false;
      if (filterTab !== 'all' && item.status !== filterTab) {
        return false;
      }
      if (!q) {
        return true;
      }
      return `${item.title} ${item.streamUrl} ${item.sourcePageUrl || ''} ${item.origin} ${item.categoryLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [sources, filterTab, searchQuery]);

  const needsPublicationReview = (item: AdminSourceRecord) =>
    item.status === 'pending' || (item.status === 'approved' && Boolean(item.publicationBlockers?.length));
  const visiblePendingSources = filteredSources.filter(needsPublicationReview);
  const selectedPendingSources = sources.filter((item) => !isLiveSourceRecord(item) && needsPublicationReview(item) && selectedSourceIds.includes(item.id));
  const allVisiblePendingSelected = visiblePendingSources.length > 0 &&
    visiblePendingSources.every((item) => selectedSourceIds.includes(item.id));

  const handleUploadVodFile = async () => {
    if (!vodFile || !isApiConnected || vodUploading) return;
    if (!/^video\/(mp4|quicktime|webm|x-matroska)$/.test(vodFile.type) && !/\.(mp4|mov|webm|mkv)$/i.test(vodFile.name)) {
      setNotice({type:'error',message:'Chỉ chấp nhận MP4, MOV, WebM hoặc MKV.'}); return;
    }
    if (vodFile.size > 10 * 1024 * 1024 * 1024) {
      setNotice({type:'error',message:'Tệp vượt giới hạn 10 GB.'}); return;
    }
    setVodUploading(true); setVodProgress(0);
    try {
      const title = vodTitle.trim() || vodFile.name.replace(/\.[^.]+$/,'');
      const session = await apiRequest('/api/admin/stream/direct-upload', {
        method:'POST', body:JSON.stringify({filename:vodFile.name,fileSize:vodFile.size,fileType:vodFile.type}),
      });
      const endpoint = String(session.uploadURL || '');
      if (!/^https:\/\//i.test(endpoint)) throw new Error('Cloudflare không trả về URL tải hợp lệ.');
      const uploadProtocol = String(session.uploadProtocol || 'tus');
      if (uploadProtocol === 'basic-post') {
        if (vodFile.size > 200 * 1024 * 1024) throw new Error('Cloudflare Stream Binding chỉ hỗ trợ tải trực tiếp tối đa 200 MB.');
        const form = new FormData();
        form.append('file', vodFile, vodFile.name);
        const uploaded = await fetch(endpoint, {method:'POST', body:form});
        if (!uploaded.ok) throw new Error('Tải video lên Cloudflare Stream thất bại (HTTP '+uploaded.status+').');
        setVodProgress(100);
      } else {
        const metadata = 'name ' + btoa(unescape(encodeURIComponent(title))) + ',filetype ' + btoa(vodFile.type || 'video/mp4');
        const created = await fetch(endpoint, {method:'POST',headers:{
          'Tus-Resumable':'1.0.0','Upload-Length':String(vodFile.size),'Upload-Metadata':metadata,
        }});
        if (!created.ok) throw new Error('Không tạo được phiên TUS ('+created.status+').');
        const location = created.headers.get('Location');
        if (!location) throw new Error('Cloudflare không trả về địa chỉ TUS.');
        const uploadUrl = new URL(location, endpoint).toString();
        let offset = 0;
        const chunkSize = 8 * 1024 * 1024;
        while (offset < vodFile.size) {
          const chunk = vodFile.slice(offset, Math.min(offset + chunkSize, vodFile.size));
          const response = await fetch(uploadUrl,{method:'PATCH',headers:{
            'Tus-Resumable':'1.0.0','Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream',
          },body:chunk});
          if (!response.ok) throw new Error('Tải video lỗi tại '+Math.round(offset/vodFile.size*100)+'% (HTTP '+response.status+').');
          const next = Number(response.headers.get('Upload-Offset'));
          if (!Number.isSafeInteger(next) || next <= offset) throw new Error('Cloudflare trả offset TUS không hợp lệ.');
          offset = next; setVodProgress(Math.min(100,Math.round(offset/vodFile.size*100)));
        }
      }
      const uid = String(session.uid || '');
      if (!uid) throw new Error('Thiếu Cloudflare Stream UID sau khi tải.');
      const streamUrl = 'https://videodelivery.net/' + encodeURIComponent(uid) + '/manifest/video.m3u8';
      setVodProcessingStatus('Đã tải lên. Đang chờ Cloudflare Stream mã hóa…');
      let processingNoticeType: 'success' | 'error' = 'success';
      let processingMessage = 'Video đã tải lên nhưng Cloudflare Stream chưa xác nhận xử lý hoàn tất. Video sẽ chưa công khai cho đến khi hoàn tất kiểm duyệt.';
      let streamReady = false;
      try {
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const status = await apiRequest('/api/admin/stream/' + encodeURIComponent(uid) + '/status');
          const percent = typeof status.pctComplete === 'number' ? status.pctComplete : null;
          const state = typeof status.state === 'string' ? status.state : 'unknown';
          setVodProcessingStatus(
            state === 'ready'
              ? 'Cloudflare Stream đã mã hóa xong.'
              : 'Cloudflare Stream đang xử lý: ' + state + (percent === null ? '' : ' · ' + Math.round(percent) + '%'),
          );
          if (state === 'error') {
            processingNoticeType = 'error';
            processingMessage = 'Cloudflare Stream không xử lý được video (' + (status.errorReasonCode || 'processing_error') + ').';
            break;
          }
          if (status.readyForPublication === true) {
            streamReady = true;
            break;
          }
          if (attempt === 59) {
            processingMessage = 'Video đã tải lên; Cloudflare vẫn đang mã hóa. Hệ thống sẽ chưa đưa vào catalog cho đến khi video sẵn sàng.';
          } else {
            await new Promise(resolve => window.setTimeout(resolve, 5000));
          }
        }
      } catch (statusError) {
        processingNoticeType = 'error';
        processingMessage = 'Video đã tải lên nhưng chưa xác minh được trạng thái xử lý; chưa thể đưa vào catalog. ' +
          (statusError instanceof Error ? statusError.message : '');
      }
      if (streamReady) {
        const imported = await apiRequest('/api/admin/video-sources/import',{method:'POST',body:JSON.stringify({
          provider:'kinostream',
          records:[{external_id:uid,title,description:'Uploaded to Cloudflare Stream',category:'cinema',source_url:streamUrl,stream_url:streamUrl,stream_type:'HLS',metadata:{origin:'cloudflare_stream',stream_uid:uid,upload_filename:vodFile.name,publication_status:'pending_review',rights_status:'pending_review'}}],
        })});
        if (!imported.source_ids?.[0]) throw new Error('Video đã mã hóa xong nhưng API catalog không xác nhận đã tạo bản ghi công khai.');
        processingMessage = 'Video đã tải lên và mã hóa hoàn tất; bản ghi đang chờ Admin duyệt và chưa được công khai.';
        processingMessage = 'Video đã tải lên và mã hóa hoàn tất; bản ghi được đưa vào hàng chờ kiểm duyệt, chưa công khai.';
        await reloadSources();
      }
      setVodFile(null); setVodTitle('');
      setNotice({type:processingNoticeType,message:processingMessage+' UID: '+uid+'.'});
    } catch(error) {
      setNotice({type:'error',message:error instanceof Error?error.message:'Không thể tải video lên Cloudflare Stream.'});
    } finally { setVodUploading(false); setVodProcessingStatus(''); }
  };

  const handleAddDirectSource = async () => {
    if (directCheckingRef.current) return;
    const created = createDirectStreamSource({
      title: directTitle, streamUrl: directUrl, category: directCategory,
      resolution: directResolution, status: 'pending',
    });
    if (created.error || !created.record) {
      setNotice({type: 'error', message: created.error || 'URL không hợp lệ.'});
      return;
    }

    directCheckingRef.current = true;
    setDirectChecking(true);
    setNotice(null);
    try {
      const probe = await probeDirectStreamUrl(created.record.streamUrl, {signal});
      if (signal.aborted) return;
      if (!probe.valid) {
        setNotice({
          type: 'error',
          message: 'Không thể nhập nguồn: ' + (probe.message || 'URL không trả về HLS, MP4 hoặc WebM hợp lệ.'),
        });
        return;
      }
    } finally {
      directCheckingRef.current = false;
      setDirectChecking(false);
    }

    if (/\b(live|livestream)\b|trực tiếp|phát trực tiếp/i.test(directTitle) || /\/live-bvc\/|\/live\//i.test(directUrl)) {
      setNotice({type: 'error', message: 'Nguồn Live không được nhập vào hệ thống VOD.'});
      return;
    }
    const directPoster = directPosterUrl.trim();
    if (directPoster && !/^https:\/\//i.test(directPoster)) {
      setNotice({type: 'error', message: 'Ảnh bìa phải là URL HTTPS thật.'});
      return;
    }


    try {
      const imported = await apiRequest('/api/admin/video-sources/import', {
        method: 'POST',
        body: JSON.stringify({provider: 'kinostream', records: [{
          external_id: created.record.id, title: created.record.title,
          description: created.record.description, category: created.record.category,
          source_url: created.record.streamUrl, playback_url: created.record.streamUrl, stream_url: created.record.streamUrl,
          stream_type: inferStreamTag(created.record.streamUrl),
          metadata: {resolution: created.record.resolution},
        }]}),
      });
      const sourceId = imported.source_ids?.[0];
      if (!sourceId) {
        throw new Error(imported.duplicate_or_invalid
          ? 'Nguồn trùng lặp hoặc không hợp lệ; không có bản ghi mới để xử lý.'
          : 'HGXXX không trả về ID nguồn sau khi nhập.');
      }

      if (directPoster) {
        await apiRequest('/api/admin/video-sources/' + encodeURIComponent(sourceId), {
          method: 'PATCH',
          body: JSON.stringify({thumbnail_url: directPoster, reason: 'Admin attached a real video poster.'}),
        });
      }


      await reloadSources();
      if (signal.aborted) return;
      setDirectUrl('');
      setDirectTitle('');
      setDirectPosterUrl('');
      setNotice({
        type: 'success',
        message: 'Đã đưa nguồn vào hàng chờ. Hệ thống sẽ tự kiểm tra và gửi yêu cầu bổ sung nếu còn thiếu điều kiện.',
      });
    } catch (error) {
      if (signal.aborted) return;
      await reloadSources().catch(() => undefined);
      if (signal.aborted) return;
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
    void handleAddDirectSource();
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
              category: record.category, source_url: record.sourcePageUrl || record.streamUrl,
              playback_url: record.streamUrl, stream_url: record.streamUrl,
              stream_type: inferStreamTag(record.streamUrl),
              metadata: {
                origin: record.origin,
                imported_from: file.name,
                source_page_url: record.sourcePageUrl || '',
                resolution: record.resolution,
                source_manifest_url: record.streamUrl,
                rights_status: 'pending_review',
                publication_status: 'hidden',
                distribution_rights_verified: false,
                age_verified: false,
                consent_verified: false,
                safety_status: 'PENDING_REVIEW',
              },
            })),
          }),
        });
        await reloadSources();
        if (signal.aborted) return;
        setNotice({type: 'success', message: 'Đã gửi ' + parsed.records.length + ' URL media trực tiếp vào hàng chờ HGXXX; bỏ qua ' + parsed.invalidCount + ' dòng không có URL phát thật và chặn ' + parsed.blockedCount + ' mục theo bộ lọc an toàn. Bản ghi giữ hidden / pending_review, thiếu xác minh hoặc ảnh bìa thì không thể công khai.'});
      }
    } catch (error) {
      if (signal.aborted) return;
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể nhập tệp nguồn.'});
    } finally {
      event.target.value = '';
    }
  };

  const handleSavePoster = async (record: AdminSourceRecord) => {
    const streamUrl = (record.streamUrl || '').trim();
    if (!/^https:\/\//i.test(streamUrl) || /\/live-bvc\/|\/live\//i.test(streamUrl) ||
        /\b(live|livestream)\b|trực tiếp|phát trực tiếp/i.test(record.title)) {
      setNotice({type: 'error', message: 'Video phải có nguồn phát VOD HTTPS hợp lệ; nguồn Live không được duyệt.'});
      return;
    }
    const posterUrl = (posterUrls[record.id] ?? record.thumbnailUrl ?? '').trim();
    if (!/^https:\/\//i.test(posterUrl)) {
      setNotice({type: 'error', message: 'Ảnh bìa phải là URL HTTPS thật, không dùng ảnh giả hoặc placeholder.'});
      return;
    }
    setPosterSavingId(record.id);
    try {
      const imageLoaded = await new Promise<boolean>((resolve) => {
        const image = new Image();
        image.onload = () => resolve(true);
        image.onerror = () => resolve(false);
        image.src = adminPosterSrc(posterUrl);
      });
      if (!imageLoaded) throw new Error('URL ảnh không tải được ảnh thật. Hãy dùng URL HTTPS trực tiếp tới JPG, PNG, WebP hoặc AVIF.');
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id), {
        method: 'PATCH',
        body: JSON.stringify({thumbnail_url: posterUrl, reason: 'Admin attached a real video poster.'}),
      });
      await reloadSources();
      if (signal.aborted) return;
      setPosterUrls((current) => ({...current, [record.id]: posterUrl}));
      setNotice({type: 'success', message: 'Đã lưu ảnh bìa thật cho ' + record.title + ' và ghi nhật ký quản trị.'});
    } catch (error) {
      if (signal.aborted) return;
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể lưu ảnh bìa.'});
    } finally {
      setPosterSavingId(null);
    }
  };

  const handleSavePlayback = async (record: AdminSourceRecord) => {
    const url = (playbackUrls[record.id] ?? record.streamUrl ?? '').trim();
    if (!/^https:\/\//i.test(url) || /\/live-bvc\/|\/live\//i.test(url)) {
      setNotice({type: 'error', message: 'URL phát phải là HTTPS VOD, không phải trang nguồn hoặc luồng Live.'});
      return;
    }
    setRecordActionBusy((current) => ({...current, [record.id]: true}));
    try {
      const probe = await probeDirectStreamUrl(url, {signal});
      if (!probe.valid) throw new Error(probe.message || 'URL chưa trả về HLS/MP4/WebM hợp lệ.');
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id), {
        method: 'PATCH',
        body: JSON.stringify({playback_url: url, stream_url: url, reason: 'Admin verified and saved the direct VOD playback URL.'}),
      });
      await reloadSources();
      setPlaybackUrls((current) => ({...current, [record.id]: url}));
      setNotice({type: 'success', message: 'Đã kiểm tra và lưu URL phát VOD thật cho ' + record.title + '.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không lưu được URL phát VOD.'});
    } finally {
      setRecordActionBusy((current) => ({...current, [record.id]: false}));
    }
  };

  const handleVerifyRights = async (record: AdminSourceRecord) => {
    const evidence = rightsEvidence[record.id] || {distribution: '', age: '', consent: '', rightsHolder: '', licenseReference: ''};
    const checks = manualChecks[record.id] || {distribution_rights: false, adult_age: false, informed_consent: false, content_safety: false};
    const evidenceLinks = [evidence.distribution, evidence.age, evidence.consent].map(normalizedEvidenceUrl);
    const sourceAndPoster = [record.sourcePageUrl, record.storedThumbnailUrl].map(normalizedEvidenceUrl).filter(Boolean);
    if (!evidenceLinks.every((value): value is string => Boolean(value)) ||
        new Set(evidenceLinks).size !== 3 || evidenceLinks.some((value) => sourceAndPoster.includes(value)) ||
        !meaningfulRightsValue(evidence.rightsHolder, 2, 300) ||
        !meaningfulRightsValue(evidence.licenseReference, 3, 300)) {
      setNotice({type: 'error', message: 'Cần 3 URL HTTPS độc lập (không trùng trang nguồn/ảnh bìa), chủ thể quyền và mã giấy phép hợp lệ.'});
      return;
    }
    if (Object.values(checks).some((checked) => checked !== true) || !meaningfulRightsValue(safetyNotes[record.id] || '', 12, 3000)) {
      setNotice({type: 'error', message: 'Cần xác nhận đủ 4 mục và ghi kết quả kiểm duyệt an toàn trước khi lập biên bản.'});
      return;
    }
    setRecordActionBusy((current) => ({...current, [record.id]: true}));
    try {
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/rights', {
        method: 'PATCH',
        body: JSON.stringify({
          distribution_evidence_ref: evidence.distribution.trim(),
          age_evidence_ref: evidence.age.trim(),
          consent_evidence_ref: evidence.consent.trim(),
          rights_holder: evidence.rightsHolder.trim(),
          license_reference: evidence.licenseReference.trim(),
          rights_evidence_url: evidence.distribution.trim(),
          verification_mode: 'manual_admin_attestation',
          manual_attestation: checks,
          safety_review_notes: safetyNotes[record.id].trim(),
          reason: 'Admin manually reviewed the three evidence records and completed all four moderation attestations.',
        }),
      });
      await reloadSources();
      setNotice({type: 'success', message: 'Đã lập biên bản xác nhận thủ công có mã nhật ký máy chủ. Tải lại hàng chờ để kiểm tra điều kiện còn lại.'});
    } catch (error) {
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Bằng chứng chưa được xác minh.'});
    } finally {
      setRecordActionBusy((current) => ({...current, [record.id]: false}));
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
      if (signal.aborted) return;
      setNotice({type: 'success', message: 'Đã ghi nhận từ chối nguồn trên HGXXX.'});
    } catch (error) {
      if (signal.aborted) return;
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể từ chối nguồn.'});
    }
  };

  const handleDelete = async (record: AdminSourceRecord) => {
    try {
      await apiRequest('/api/admin/video-sources/' + encodeURIComponent(record.id) + '/review', {
        method: 'PATCH', body: JSON.stringify({action: 'block', reason: 'Blocked from KinoStream admin.'}),
      });
      await reloadSources();
      if (signal.aborted) return;
      setNotice({type: 'success', message: 'Đã khóa nguồn trên HGXXX.'});
    } catch (error) {
      if (signal.aborted) return;
      setNotice({type: 'error', message: error instanceof Error ? error.message : 'Không thể khóa nguồn.'});
    }
  };

  const handleApproveAll = async () => {
    const targets = selectedPendingSources;
    if (!targets.length || bulkBusy) return;

    const ready = targets.filter((record) =>
      (record.publicationBlockers?.length ?? 0) === 0 &&
      /^https:\/\//i.test((record.streamUrl || '').trim()) &&
      !isLiveSourceRecord(record) &&
      /^https:\/\//i.test(posterFor(record).trim())
    );
    const skipped = targets.filter((record) => !ready.some((item) => item.id === record.id));
    if (!ready.length) {
      setSelectedSourceIds(skipped.map((record) => record.id));
      setNotice({
        type: 'error',
        message: 'Không có video đủ điều kiện duyệt. Hệ thống đã tự tạo yêu cầu bổ sung cho ' +
          skipped.length + ' video chưa đạt; các video vẫn được giữ lại trong hàng chờ.',
      });
      return;
    }

    setBulkBusy(true);
    setBulkProgress({done: 0, total: ready.length});
    let approved = 0;
    let completed = 0;
    const failedIds: string[] = skipped.map((record) => record.id);
    const failureMessages: string[] = [];
    try {
      for (let offset = 0; offset < ready.length; offset += 50) {
        const batch = ready.slice(offset, offset + 50);
        try {
          const result = await apiRequest('/api/admin/video-sources/review-bulk', {
            method: 'POST',
            body: JSON.stringify({
              action: 'approve',
              reason: 'Bulk approval by authenticated KinoStream admin after automated eligibility checks.',
              source_ids: batch.map((record) => record.id),
            }),
          });
          approved += Number(result.applied || batch.length);
        } catch (error) {
          failedIds.push(...batch.map((record) => record.id));
          failureMessages.push(error instanceof Error ? error.message : 'bulk_approval_failed');
        } finally {
          completed += batch.length;
          setBulkProgress({done: completed, total: ready.length});
        }
      }
      await reloadSources().catch(() => undefined);
      if (signal.aborted) return;
      setSelectedSourceIds(failedIds);
      setNotice({
        type: approved > 0 ? 'success' : 'error',
        message: 'Đã duyệt ' + approved + '/' + ready.length +
          ' video đủ điều kiện. ' +
          (skipped.length ? skipped.length + ' video chưa đủ điều kiện đã được giữ lại và có yêu cầu bổ sung tự động; ' : '') +
          (failureMessages.length ? 'Lỗi: ' + failureMessages.slice(0, 3).join(' · ') : ''),
      });
    } finally {
      setBulkBusy(false);
      setBulkProgress({done: 0, total: 0});
    }
  };

  const posterCandidatesFor = (record: AdminSourceRecord) => Array.from(new Set([
    (posterUrls[record.id] ?? '').trim(),
    ...(record.posterCandidates || []),
    record.thumbnailUrl || '',
  ].filter((url) => /^https:\/\//i.test(url))));
  const posterFor = (record: AdminSourceRecord) => {
    const candidates = posterCandidatesFor(record);
    return candidates[posterCandidateIndex[record.id] ?? 0] || '';
  };
  const adminPosterSrc = (url: string) => '/api/admin/poster?url=' + encodeURIComponent(url);

  const handlePlaySource = (record: AdminSourceRecord) => {
    const previewUrl = record.streamUrl.trim();
    if (!/^https:\/\//i.test(previewUrl)) {
      setNotice({type: 'error', message: 'Bản ghi chưa có manifest HLS HTTPS để xem thử trong quản trị.'});
      return;
    }
    // This is an authenticated admin-only preview. It deliberately bypasses the
    // public playback endpoint, which must continue to reject hidden/pending records.
    setActiveVideo({...adminSourceToMediaItem(record), thumbnail: posterFor(record) || null, streamUrl: previewUrl});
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
      {/* Strictly Mobile-Portrait Admin Shell; per-source remediation for VOD, poster and evidence. */}
      <div className="admin-portrait-shell min-h-dvh w-full border-x border-white/[0.12] bg-black pb-12">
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
          </div>
        </header>

        <main className="space-y-4 px-4 pt-4">
          <section className="vercel-gloss rounded-none border border-white/[0.15] p-3 space-y-2">
            <form className="space-y-2" onSubmit={handleLogin}>
              <label htmlFor="hgxxx-admin-password" className="block text-xs text-zinc-300">Mật khẩu quản trị</label>
              <input
                id="hgxxx-admin-password"
                type="password"
                value={password}
                disabled={isApiConnected || isConnecting}
                onChange={(event) => setPassword(event.target.value)}
                placeholder='Nhập mật khẩu quản trị'
                autoComplete="current-password"
                enterKeyHint="done"
                className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 font-mono text-xs text-white disabled:cursor-not-allowed disabled:border-emerald-500/40 disabled:bg-zinc-950 disabled:text-zinc-400"
              />
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="submit"
                  disabled={!password || isConnecting || isApiConnected}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-none border border-white bg-white px-4 py-2 text-xs font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isConnecting ? 'Đang xác nhận…' : 'Đăng nhập'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={!isApiConnected || isConnecting}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-none border border-rose-500/50 bg-rose-950/30 px-4 py-2 text-xs font-semibold text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Đăng xuất
                </button>
              </div>
              <p className="text-[11px] text-zinc-500">{isApiConnected ? 'Phiên quản trị đã xác thực' : 'Chưa xác thực'}</p>
            </form>
          </section>
          {/* Overview */}
          <section aria-label="Tổng quan quản trị" className="space-y-3">
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">
                Quản lý video & phê duyệt
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                Quản lý toàn bộ nguồn video. Chỉ video đã duyệt và được Admin xác nhận thủ công đủ bốn mục kiểm tra mới được công khai.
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

          <nav aria-label="Các trang quản trị" className="grid grid-cols-3 gap-1 border border-white/[0.14] bg-[#080808] p-1">
            {([
              ['overview', 'Tổng quan'],
              ['review', 'Kiểm duyệt'],
              ['posters', 'Kho ảnh bìa'],
            ] as const).map(([page, label]) => (
              <button key={page} type="button" onClick={() => setAdminPage(page)} aria-current={adminPage === page ? 'page' : undefined}
                className={`min-h-[42px] border px-2 text-[11px] font-semibold ${adminPage === page ? 'border-white bg-white text-black' : 'border-transparent text-zinc-400 hover:border-white/20 hover:text-white'}`}>
                {label}
              </button>
            ))}
          </nav>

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

          {adminPage === 'overview' && <>
          <section aria-label="Tải video lên Cloudflare Stream" className="vercel-gloss rounded-none border border-white/[0.15] p-4 space-y-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2"><Upload className="h-4 w-4"/>Tải video lên Cloudflare Stream</h2>
              <p className="mt-1 text-[11px] text-zinc-400">Tải theo từng phần TUS trực tiếp từ trình duyệt. Giới hạn 10 GB/video. Video mới xuất hiện trên trang công khai ở trạng thái chờ Admin duyệt; chỉ phát sau khi được duyệt.</p>
            </div>
            <input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mkv" disabled={!isApiConnected||vodUploading} onChange={e=>setVodFile(e.target.files?.[0]||null)} className="block w-full text-xs text-zinc-300 file:mr-3 file:min-h-10 file:border file:border-white/20 file:bg-black file:px-3 file:text-xs file:text-white"/>
            {vodFile && <p className="text-[11px] text-zinc-400">{vodFile.name} · {(vodFile.size/1024/1024).toFixed(1)} MB</p>}
            <input value={vodTitle} onChange={e=>setVodTitle(e.target.value)} placeholder="Tiêu đề video (không bắt buộc)" className="min-h-[42px] w-full rounded-none border border-white/[0.16] bg-black px-3 text-sm text-white"/>
            {vodUploading && <div className="h-1.5 w-full bg-zinc-800"><div className="h-full bg-white transition-all" style={{width:vodProgress+'%'}}/></div>}
            {vodUploading && <p className="text-[11px] text-zinc-400">{vodProcessingStatus || ('Đang tải lên: ' + vodProgress + '%')}</p>}
            <button type="button" disabled={!isApiConnected||!vodFile||vodUploading} onClick={()=>void handleUploadVodFile()} className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 border border-white bg-white px-4 text-xs font-semibold text-black disabled:opacity-40"><Upload className="h-4 w-4"/>{vodUploading?(vodProcessingStatus?'Đang xử lý video…':'Đang tải video…'):'Tải video lên Stream (tối đa 10 GB)'}</button>
          </section>

          {/* Direct Stream URL Player & Publisher */}
          <section
            aria-label="Nhập nguồn vào hàng chờ HGXXX"
            className="vercel-gloss rounded-none border border-white/[0.15] p-4 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <Link2 className="h-4 w-4 text-white" aria-hidden="true" />
                <span>Nhập URL nguồn video VOD</span>
              </h2>
              <p className="font-mono text-[11px] text-zinc-400">
                Hỗ trợ HLS VOD, .mp4 và .webm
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
                  placeholder="https://example.com/vod/master.m3u8"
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
                  placeholder="Ví dụ: Phim tài liệu tập 01"
                  className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 text-base text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="direct-poster-url" className="block text-xs font-medium text-zinc-300 mb-1">
                  URL ảnh bìa thật (HTTPS)
                </label>
                <input
                  id="direct-poster-url"
                  type="url"
                  value={directPosterUrl}
                  onChange={(e) => setDirectPosterUrl(e.target.value)}
                  placeholder="https://cdn.example.com/posters/video-01.jpg"
                  className="min-h-[44px] w-full rounded-none border border-white/[0.16] bg-black px-3 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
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
                  disabled={directChecking}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 whitespace-nowrap disabled:cursor-wait disabled:opacity-60"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{directChecking ? 'Đang kiểm tra URL media…' : 'Gửi nguồn chờ duyệt'}</span>
                </button>


              </div>
            </form>
          </section>

          </>}

          {/* Moderation Queue */}
          {adminPage === 'review' && <>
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
                accept=".json,.m3u,.m3u8,.csv,.txt,.xlsx,.xls,.xlsm,application/json,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
                  onClick={() => setSelectedSourceIds((current) => Array.from(new Set([
                    ...current,
                    ...sources.filter((item) => !isLiveSourceRecord(item) && item.status === 'pending').map((item) => item.id),
                  ])))}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-none bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Check className="h-4 w-4" />
                  <span>Chọn tất cả video cần xác minh ({counts.pending})</span>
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

            <section className="vercel-gloss space-y-3 border border-white/[0.14] p-3" aria-label="Chọn và duyệt hàng loạt">
              <div className="flex items-center justify-between gap-2">
                <label className="flex min-h-[40px] items-center gap-2 text-xs text-zinc-200">
                  <input
                    type="checkbox"
                    checked={allVisiblePendingSelected}
                    disabled={!visiblePendingSources.length || bulkBusy}
                    onChange={(event) => setSelectedSourceIds((current) => event.target.checked
                      ? Array.from(new Set([...current, ...visiblePendingSources.map((item) => item.id)]))
                      : current.filter((id) => !visiblePendingSources.some((item) => item.id === id)))}
                    className="h-4 w-4 accent-white"
                  />
                  <span>Chọn tất cả video cần xác minh ({visiblePendingSources.length})</span>
                </label>
                <button
                  type="button"
                  disabled={!selectedSourceIds.length || bulkBusy}
                  onClick={() => setSelectedSourceIds([])}
                  className="min-h-[36px] border border-white/[0.16] px-2 text-[11px] text-zinc-300 disabled:opacity-40"
                >
                  Bỏ chọn
                </button>
              </div>
              <p className="text-[11px] text-zinc-400">Hệ thống tự kiểm tra URL VOD HTTPS, ảnh bìa HTTPS và loại nguồn Live cho toàn bộ lô. Không cần tích từng video.</p>
              {selectedPendingSources.length > 0 && (
                <div className="space-y-3 border-t border-white/[0.1] pt-3">
                  <div className="border border-white/[0.12] p-3">
                    <p className="text-sm font-semibold text-white">{selectedPendingSources.length} video được chọn</p>
                    <p className="mt-1 text-[11px] text-zinc-400">Bấm nút bên dưới để kiểm tra lại điều kiện cho toàn bộ lô. Video còn thiếu bằng chứng sẽ không được duyệt và tiếp tục nằm trong hàng chờ.</p>
                  </div>
                  <button type="button" onClick={() => void handleApproveAll()}
                     disabled={bulkBusy || !selectedPendingSources.length || selectedPendingSources.every((record) => (record.publicationBlockers?.length ?? 0) > 0)}
                    className="inline-flex min-h-[52px] w-full select-none touch-manipulation items-center justify-center gap-2 border border-emerald-400 bg-emerald-500 px-3 text-sm font-bold text-black disabled:opacity-40">
                    <Check className="h-5 w-5" />
                     {bulkBusy ? 'Đang duyệt ' + bulkProgress.done + '/' + bulkProgress.total + '…' : selectedPendingSources.length > 0 && selectedPendingSources.every((record) => (record.publicationBlockers?.length ?? 0) > 0) ? 'CHƯA CÓ VIDEO ĐỦ ĐIỀU KIỆN' : 'KIỂM TRA VÀ DUYỆT VIDEO ĐỦ ĐIỀU KIỆN'}
                  </button>
                </div>
              )}
            </section>

            <section className="vercel-gloss space-y-2 border border-white/[0.14] p-3" aria-label="Nhật ký kiểm duyệt">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-white">Nhật ký kiểm duyệt gần đây</h3>
                <span className="text-[10px] text-zinc-500">{auditEntries.length} bản ghi</span>
              </div>
              {auditEntries.length === 0 ? (
                <p className="text-[11px] text-zinc-500">Chưa có quyết định kiểm duyệt được ghi nhận.</p>
              ) : auditEntries.slice(0, 20).map((entry) => (
                <div key={entry.id} className="border-t border-white/[0.08] pt-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-200">{entry.action} · {entry.source_id}</span>
                    <span className={entry.outcome === 'succeeded' ? 'text-emerald-300' : entry.outcome === 'failed' ? 'text-rose-300' : 'text-amber-300'}>
                      {entry.outcome}
                    </span>
                  </div>
                  <p className="mt-0.5 text-zinc-500">{entry.reviewer_id} · {entry.created_at}</p>
                  {entry.reason && <p className="mt-0.5 text-zinc-400">{entry.reason}</p>}
                </div>
              ))}
            </section>

            {filteredSources.length === 0 ? (
              <div className="vercel-gloss rounded-none border border-white/[0.14] px-4 py-10 text-center">
                <p className="font-display text-base font-semibold text-white">
                  Không có nguồn nào trong trạng thái này
                </p>
                <p className="mt-1 text-sm text-zinc-400">
                  Video đang chờ duyệt sẽ xuất hiện tại đây.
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
                      className="vercel-card flex flex-col justify-between gap-3 rounded-none border border-white/[0.14] p-3"
                    >
                      <button
                        type="button"
                        onClick={() => handlePlaySource(src)}
                        disabled={!src.streamUrl}
                        aria-label={'Phát thử ' + src.title}
                        className="group relative block aspect-video w-full overflow-hidden border border-white/[0.14] bg-[#080808] text-left disabled:cursor-not-allowed"
                      >
                        {posterFor(src) && !posterImageErrors[src.id] ? (
                          <img
                            src={adminPosterSrc(posterFor(src))}
                            alt={'Ảnh bìa ' + src.title}
                            loading="lazy"
                            onError={() => {
                              const candidates = posterCandidatesFor(src);
                              const index = posterCandidateIndex[src.id] ?? 0;
                              if (index + 1 < candidates.length) setPosterCandidateIndex((current) => ({...current, [src.id]: index + 1}));
                              else setPosterImageErrors((current) => ({...current, [src.id]: true}));
                            }}
                            onLoad={() => setPosterImageErrors((current) => ({...current, [src.id]: false}))}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-zinc-500">
                            {posterImageErrors[src.id] ? 'Ảnh bìa lỗi · chọn URL ảnh khác bên dưới' : 'Chưa có ảnh bìa thật'}
                          </span>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors group-hover:bg-black/45">
                          <span className="flex h-12 w-12 items-center justify-center border border-white/80 bg-black/80 text-white">
                            <Play className="h-5 w-5 fill-current" />
                          </span>
                        </span>
                        {!src.streamUrl && <span className="absolute bottom-2 left-2 border border-white/20 bg-black/85 px-2 py-1 text-[10px] text-zinc-300">Chưa có nguồn phát</span>}
                      </button>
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

                        {(src.publicationBlockers?.length ?? 0) > 0 && (
                          <div className="border border-amber-500/30 bg-amber-500/[0.05] p-2.5" aria-label="Điều kiện còn thiếu để công khai">
                            <p className="mb-1.5 text-[11px] font-semibold text-amber-200">Chưa đủ điều kiện công khai · {src.publicationBlockers?.length} mục</p>
                            <ul className="space-y-1 text-[11px] leading-4 text-zinc-300">
                              {src.publicationBlockers?.map((reason) => (
                                <li key={reason} className="border-t border-amber-500/10 pt-1.5">
                                  <div className="flex gap-2"><span className="text-amber-400">•</span><span className="font-medium">{reason}</span></div>
                                  <p className="pl-3.5 pt-0.5 text-[10px] leading-4 text-amber-100/75">Cách bổ sung: {publicationGuidance(reason)}</p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="space-y-2 border border-white/[0.12] p-2.5">
                        <label className="block text-[11px] text-zinc-300" htmlFor={'playback-url-' + src.id}>URL phát VOD trực tiếp (HTTPS · MP4/HLS/WebM)</label>
                        <input
                          id={'playback-url-' + src.id}
                          type="url"
                          value={playbackUrls[src.id] ?? src.streamUrl ?? ''}
                          onChange={(event) => setPlaybackUrls((current) => ({...current, [src.id]: event.target.value}))}
                          placeholder="https://cdn.example.com/video/master.m3u8"
                          className="min-h-[40px] w-full border border-white/[0.16] bg-black px-2.5 font-mono text-[11px] text-white"
                        />
                        <button type="button" disabled={recordActionBusy[src.id] || !/^https:\/\//i.test((playbackUrls[src.id] ?? src.streamUrl ?? '').trim())}
                          onClick={() => void handleSavePlayback(src)}
                          className="min-h-[38px] w-full border border-white/[0.2] px-3 text-[11px] text-white disabled:opacity-40">
                          {recordActionBusy[src.id] ? 'Đang kiểm tra…' : 'Kiểm tra và lưu URL phát VOD'}
                        </button>
                        <p className="break-all font-mono text-[10px] text-zinc-500">Trang nguồn: {src.sourcePageUrl || 'Chưa có URL nguồn riêng'}</p>
                      </div>

                      <div className="space-y-2 border border-white/[0.12] p-2.5">
                        <p className="text-[11px] font-semibold text-white">Hồ sơ 3 xác nhận bắt buộc</p>
                        {([
                          ['distribution', 'Hồ sơ quyền phân phối / giấy phép'],
                          ['age', 'Hồ sơ xác minh người trưởng thành'],
                          ['consent', 'Hồ sơ đồng ý sử dụng / phát hành'],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="block space-y-1 text-[10px] text-zinc-400">
                            {label}
                            <input type="url" value={rightsEvidence[src.id]?.[key] || ''}
                              onChange={(event) => setRightsEvidence((current) => ({
                                ...current, [src.id]: {...(current[src.id] || {distribution: '', age: '', consent: '', rightsHolder: '', licenseReference: ''}), [key]: event.target.value},
                              }))}
                              placeholder="https://evidence.example.com/document.pdf"
                              className="min-h-[38px] w-full border border-white/[0.16] bg-black px-2.5 font-mono text-[10px] text-white" />
                          </label>
                        ))}
                        <label className="block space-y-1 text-[10px] text-zinc-400">
                          Chủ thể nắm giữ quyền phân phối
                          <input type="text" value={rightsEvidence[src.id]?.rightsHolder || ''}
                            onChange={(event) => setRightsEvidence((current) => ({
                              ...current, [src.id]: {...(current[src.id] || {distribution: '', age: '', consent: '', rightsHolder: '', licenseReference: ''}), rightsHolder: event.target.value},
                            }))}
                            placeholder="Tên pháp nhân / chủ sở hữu quyền"
                            className="min-h-[38px] w-full border border-white/[0.16] bg-black px-2.5 text-[11px] text-white" />
                        </label>
                        <label className="block space-y-1 text-[10px] text-zinc-400">
                          Mã giấy phép / hợp đồng phân phối
                          <input type="text" value={rightsEvidence[src.id]?.licenseReference || ''}
                            onChange={(event) => setRightsEvidence((current) => ({
                              ...current, [src.id]: {...(current[src.id] || {distribution: '', age: '', consent: '', rightsHolder: '', licenseReference: ''}), licenseReference: event.target.value},
                            }))}
                            placeholder="Số hợp đồng hoặc mã giấy phép"
                            className="min-h-[38px] w-full border border-white/[0.16] bg-black px-2.5 text-[11px] text-white" />
                        </label>
                        {([
                          ['distribution_rights', 'Tôi đã kiểm tra giấy phép và quyền phân phối hợp lệ.'],
                          ['adult_age', 'Tôi đã kiểm tra hồ sơ và xác nhận tất cả người xuất hiện đều là người trưởng thành.'],
                          ['informed_consent', 'Tôi đã kiểm tra hồ sơ đồng ý sử dụng và phát hành.'],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="flex items-start gap-2 text-[10px] leading-4 text-zinc-300">
                            <input type="checkbox" checked={manualChecks[src.id]?.[key] === true}
                              onChange={(event) => setManualChecks((current) => ({...current, [src.id]: {
                                ...(current[src.id] || {distribution_rights: false, adult_age: false, informed_consent: false, content_safety: false}),
                                [key]: event.target.checked,
                              }}))}
                              className="mt-0.5 h-4 w-4 shrink-0 accent-white" />
                            {label}
                          </label>
                        ))}
                        <button type="button" disabled={recordActionBusy[src.id] ||
                          Object.values(manualChecks[src.id] || {}).filter(Boolean).length !== 4 ||
                          (safetyNotes[src.id] || '').trim().length < 12 ||
                          (![rightsEvidence[src.id]?.distribution, rightsEvidence[src.id]?.age, rightsEvidence[src.id]?.consent].every((value) => /^https:\/\//i.test((value || '').trim())) || !rightsEvidence[src.id]?.rightsHolder?.trim() || !rightsEvidence[src.id]?.licenseReference?.trim())}
                          onClick={() => void handleVerifyRights(src)}
                          className="min-h-[40px] w-full border border-white/[0.2] px-3 text-[11px] text-white disabled:opacity-40">
                          Lập biên bản xác nhận đủ 4 mục
                        </button>
                        <p className="text-[10px] leading-4 text-zinc-500">Chỉ lập biên bản sau khi người quản trị kiểm tra hồ sơ thật, phát thử video và tự xác nhận đủ bốn mục. Không có thao tác tự động đánh dấu.</p>
                      </div>

                      <div className="space-y-2 border border-white/[0.12] p-2.5">
                        <p className="text-[11px] font-semibold text-white">Xác nhận an toàn nội dung</p>
                        <label className="flex items-start gap-2 text-[10px] leading-4 text-zinc-300">
                          <input type="checkbox" checked={manualChecks[src.id]?.content_safety === true}
                            onChange={(event) => setManualChecks((current) => ({...current, [src.id]: {
                              ...(current[src.id] || {distribution_rights: false, adult_age: false, informed_consent: false, content_safety: false}),
                              content_safety: event.target.checked,
                            }}))}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-white" />
                          Tôi đã phát thử và rà soát video; không phát hiện dấu hiệu xâm hại, người chưa đủ tuổi hoặc nội dung bị cấm.
                        </label>
                        <textarea value={safetyNotes[src.id] || ''} onChange={(event) => setSafetyNotes((current) => ({...current, [src.id]: event.target.value}))}
                          placeholder="Ghi kết quả sau khi phát thử và rà soát toàn bộ video…"
                          rows={3} className="w-full border border-white/[0.16] bg-black p-2.5 text-[11px] text-white" />
                        <p className="text-[10px] leading-4 text-zinc-500">Xác nhận này được ghi tên người quản trị và mã nhật ký. Không xác nhận nếu chưa xem toàn bộ video hoặc phát hiện vi phạm.</p>
                      </div>

                      <div className="border border-white/[0.1] bg-black px-2.5 py-2 font-mono text-[11px] text-zinc-300 truncate" title={src.streamUrl}>
                        {src.streamUrl || 'Metadata đã nhập · chưa có URL phát'}
                      </div>
                      </div>
                      {approvalFeedback[src.id] && (
                        <p role="status" aria-live="polite" className="border border-amber-400/40 bg-amber-400/[0.06] px-3 py-2 text-xs leading-5 text-amber-100">{approvalFeedback[src.id]}</p>
                      )}

                      <div className="space-y-2 border-t border-white/[0.1] pt-3">
                        {(posterUrls[src.id] ?? src.thumbnailUrl) && !posterImageErrors[src.id] ? (
                          <img src={posterUrls[src.id] ?? src.thumbnailUrl} alt={'Ảnh bìa ' + src.title} loading="lazy" onError={() => setPosterImageErrors((current) => ({...current, [src.id]: true}))} onLoad={() => setPosterImageErrors((current) => ({...current, [src.id]: false}))} className="aspect-video w-full max-h-44 border border-white/[0.12] object-cover" />
                        ) : (
                          <div className="flex aspect-video w-full max-h-44 items-center justify-center border border-dashed border-white/[0.18] text-xs text-zinc-500">
                            {posterImageErrors[src.id] ? 'Ảnh bìa không tải được · cần thay ảnh' : 'Chưa có ảnh bìa thật'}
                          </div>
                        )}
                        <label className="block text-[11px] text-zinc-400" htmlFor={'poster-url-' + src.id}>URL ảnh bìa thật (HTTPS)</label>
                        <input
                          id={'poster-url-' + src.id}
                          type="url"
                          value={posterUrls[src.id] ?? src.thumbnailUrl ?? ''}
                          onChange={(event) => { setPosterImageErrors((current) => ({...current, [src.id]: false})); setPosterUrls((current) => ({...current, [src.id]: event.target.value})); }}
                          placeholder="https://cdn.example.com/poster.jpg"
                          className="min-h-[40px] w-full border border-white/[0.16] bg-black px-2.5 font-mono text-[11px] text-white placeholder:text-zinc-500"
                        />
                        <button
                          type="button"
                          disabled={posterSavingId === src.id || !/^https:\/\//i.test((posterUrls[src.id] ?? src.thumbnailUrl ?? '').trim())}
                          onClick={() => void handleSavePoster(src)}
                          className="min-h-[36px] border border-white/[0.16] px-3 text-[11px] text-zinc-200 disabled:opacity-40"
                        >
                          {posterSavingId === src.id ? 'Đang lưu ảnh bìa…' : 'Lưu ảnh bìa'}
                        </button>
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

                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
            <section aria-label="Lịch sử video Telegram đang chờ" className="mt-5 space-y-3 border border-white/[0.14] p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">Lịch sử video Telegram · @hcclip</h2>
                  <p className="mt-1 text-[11px] text-zinc-400">Nguồn lịch sử riêng, không trộn trạng thái với danh mục HGXXX.</p>
                </div>
                <span className="font-mono text-xs text-amber-300">{telegramMedia.length.toLocaleString('vi-VN')} video</span>
              </div>
              {telegramMedia.length === 0 ? (
                <p className="border border-white/10 p-3 text-xs text-zinc-500">Chưa tải được dữ liệu Telegram. Mở mục Telegram Video Source để chạy nhập lịch sử nếu cần.</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3">
                    {telegramMedia.slice(telegramPage * 40, telegramPage * 40 + 40).map((item) => (
                      <article key={item.id} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 border border-white/[0.12] p-2.5">
                        <button type="button" disabled={!item.playback_url} onClick={() => {
                          if (!item.playback_url) return;
                          const candidate = {
                            id: item.id, title: item.title, subtitle: 'Telegram @hcclip',
                            description: item.description || '', category: 'cinema' as const,
                            categoryLabel: 'Telegram', durationSec: item.duration_seconds || 0,
                            views: 0, year: item.release_year || (item.message_date ? new Date(item.message_date).getFullYear() : 0),
                            resolution: '1080p' as const, hlsTag: item.playback_type || 'VOD',
                            director: '', thumbnail: item.thumbnail_url || null,
                            accentGradient: 'from-zinc-900 to-black', streamUrl: item.playback_url,
                          } as MediaItem;
                          setActiveVideo(candidate);
                        }} className="relative flex aspect-[3/4] items-center justify-center border border-white/15 bg-[#080808] disabled:cursor-not-allowed">
                          {item.thumbnail_url ? <img src={item.thumbnail_url} alt={'Ảnh bài Telegram ' + item.title} className="absolute inset-0 h-full w-full object-cover" loading="lazy" /> : <span className="px-2 text-center text-[10px] text-zinc-500">Chưa có ảnh gốc</span>}
                          <span className="relative flex h-9 w-9 items-center justify-center border border-white/70 bg-black/80"><Play className="h-4 w-4 fill-current" /></span>
                        </button>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="border border-amber-500/30 px-1.5 py-0.5 text-[10px] text-amber-300">{item.moderation_status || 'pending'}</span>
                            <span className="text-[10px] text-zinc-500">Quyền: {item.rights_status || 'pending'}</span>
                          </div>
                          <h3 className="line-clamp-3 text-xs font-semibold text-white">{item.title}</h3>
                          <p className="text-[10px] text-zinc-500">{item.source_label || '@hcclip'} · {item.message_date || 'Chưa rõ ngày'}{item.release_year ? ' · ' + item.release_year : ''}</p>
                          <p className="text-[10px] leading-4 text-zinc-400">Tiếp nhận: {item.ingest_status}. {item.playback_url ? 'Có URL phát, cần kiểm tra.' : 'Chưa có file/URL phát; không thể phát thử hoặc công khai.'}</p>
                          {item.telegram_post_url && <a href={item.telegram_post_url} target="_blank" rel="noreferrer" className="inline-flex min-h-[32px] items-center gap-1 border border-white/20 px-2 text-[10px] text-zinc-200 underline">Mở bài gốc <Link2 className="h-3 w-3" /></a>}
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="flex items-center justify-between border-t border-white/10 pt-2">
                    <button type="button" disabled={telegramPage === 0} onClick={() => setTelegramPage((page) => Math.max(0, page - 1))} className="min-h-[36px] border border-white/20 px-3 text-xs disabled:opacity-40">Trang trước</button>
                    <span className="text-[10px] text-zinc-500">{telegramPage + 1}/{Math.max(1, Math.ceil(telegramMedia.length / 40))} · 40 mục/trang</span>
                    <button type="button" disabled={(telegramPage + 1) * 40 >= telegramMedia.length} onClick={() => setTelegramPage((page) => page + 1)} className="min-h-[36px] border border-white/20 px-3 text-xs disabled:opacity-40">Trang sau</button>
                  </div>
                </>
              )}
            </section>
            <section aria-label="Ứng viên ảnh Telegram" className="mt-3 space-y-2 border border-white/[0.14] p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Bài ảnh Telegram chưa ghép</h2>
                <span className="font-mono text-xs text-zinc-400">{telegramAssets.length.toLocaleString('vi-VN')} ảnh tham chiếu</span>
              </div>
              <p className="text-[11px] leading-5 text-zinc-400">Đây là liên kết bài ảnh, không phải file ảnh đã tải. Chưa tự ghép làm poster khi chưa xác định đúng video.</p>
              <div className="grid grid-cols-2 gap-2">
                {telegramAssets.slice(0, 24).map((asset) => (
                  <a key={asset.id} href={asset.telegram_post_url} target="_blank" rel="noreferrer" className="min-w-0 border border-white/10 p-2">
                    {asset.thumbnail_url ? <img src={asset.thumbnail_url} alt="" loading="lazy" className="mb-2 aspect-video w-full object-cover" /> : <div className="mb-2 flex aspect-video items-center justify-center border border-white/10 text-[10px] text-zinc-500">Chưa có ảnh tải về</div>}
                    <span className="block line-clamp-2 text-[10px] text-zinc-300">{asset.caption_text || 'Bài ảnh Telegram #' + asset.telegram_post_url.split('/').pop()}</span>
                  </a>
                ))}
              </div>
            </section>
          </>}

          {adminPage === 'posters' && (
            <section aria-label="Thư viện ảnh bìa kiểm duyệt" className="space-y-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">Kho ảnh bìa thật</h2>
                <p className="mt-1 text-xs text-zinc-400">Ảnh lấy từ metadata nguồn và URL poster đã xác minh. Chạm ảnh để xem video trong trình phát quản trị.</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {filteredSources.map((record) => {
                  const candidates = record.posterCandidates || [];
                  const index = posterCandidateIndex[record.id] ?? 0;
                  const poster = posterFor(record);
                  return (
                    <article key={record.id} className="vercel-card min-w-0 border border-white/[0.14] p-2">
                      <button type="button" onClick={() => handlePlaySource(record)} disabled={!record.streamUrl}
                        className="group relative block aspect-[3/4] w-full overflow-hidden border border-white/[0.12] bg-black text-left disabled:cursor-not-allowed">
                        {poster && !posterImageErrors[record.id] ? (
                          <img src={adminPosterSrc(poster)} alt={'Ảnh bìa ' + record.title} loading="lazy"
                            onError={() => {
                              const allCandidates = posterCandidatesFor(record);
                              if (index + 1 < allCandidates.length) setPosterCandidateIndex((current) => ({...current, [record.id]: index + 1}));
                              else setPosterImageErrors((current) => ({...current, [record.id]: true}));
                            }}
                            onLoad={() => setPosterImageErrors((current) => ({...current, [record.id]: false}))}
                            className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center px-2 text-center text-[11px] text-zinc-500">{posterImageErrors[record.id] ? 'Không tải được ảnh bìa' : 'Chưa có ảnh bìa thật'}</span>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/45">
                          <span className="flex h-11 w-11 items-center justify-center border border-white/70 bg-black/75 text-white"><Play className="h-5 w-5 fill-current" /></span>
                        </span>
                      </button>
                      <p className="mt-2 line-clamp-2 min-h-9 text-xs font-semibold text-white">{record.title}</p>
                      <div className="mt-2 flex items-center justify-between gap-1">
                        <span className="text-[10px] text-zinc-500">{candidates.length} ảnh nguồn</span>
                        <span className="text-[10px] text-zinc-400">{STATUS_BADGE[record.status].label}</span>
                      </div>
                      {candidates.length > 1 && (
                        <button type="button" onClick={() => { setPosterImageErrors((current) => ({...current, [record.id]: false})); setPosterCandidateIndex((current) => ({...current, [record.id]: (index + 1) % candidates.length})); }}
                          className="mt-2 min-h-[34px] w-full border border-white/[0.16] text-[10px] text-zinc-300">Ảnh tiếp theo</button>
                      )}
                    </article>
                  );
                })}
              </div>
              {filteredSources.length === 0 && <p className="border border-white/15 p-5 text-center text-xs text-zinc-500">Không có nguồn phù hợp bộ lọc.</p>}
            </section>
          )}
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
      <Analytics />
      <SpeedInsights />
    </div>
  );
}

