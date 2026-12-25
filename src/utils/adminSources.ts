import {MediaCategory, MediaItem, StreamQuality} from './mediaCatalog';

export type AdminSourceStatus = 'pending' | 'approved' | 'rejected';

export interface AdminSourceRecord {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category: Exclude<MediaCategory, 'all'>;
  categoryLabel: string;
  streamUrl: string;
  thumbnailUrl?: string;
  posterCandidates?: string[];
  storedThumbnailUrl?: string;
  autoPosterNeedsSave?: boolean;
  autoPlaybackNeedsSave?: boolean;
  publicationBlockers?: string[];
  isLive?: boolean;
  resolution: StreamQuality;
  durationSec: number;
  origin: string;
  status: AdminSourceStatus;
  createdAt: string;
}

export const ADMIN_SOURCES_STORAGE_KEY = 'kinostream_admin_sources_v1';
export const CUSTOM_CATALOG_STORAGE_KEY = 'kinostream_custom_catalog_v1';

const CATEGORY_LABELS: Record<Exclude<MediaCategory, 'all'>, string> = {
  cinema: 'Điện ảnh',
  documentary: 'Tài liệu',
  music: 'Âm nhạc',
  sports: 'Thể thao',
  culture: 'Văn hóa',
};

const BLOCKED_TERMS_PATTERN =
  /(\bporn\b|\bxxx\b|\bnsfw\b|\bhentai\b|\bincest\b|\brape\b|迷奸|强奸|乱伦|色情|成人片|无码|偷拍|中出)/i;

export const DIRECT_URL_SAMPLES = [
  {
    label: 'Mux Test HLS (.m3u8)',
    title: 'Luồng thử nghiệm HLS Adaptive',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    category: 'documentary' as const,
  },
  {
    label: 'Big Buck Bunny (.mp4)',
    title: 'Big Buck Bunny — Phim hoạt hình mẫu',
    url: 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4',
    category: 'cinema' as const,
  },
];

export const DEFAULT_ADMIN_SOURCES: AdminSourceRecord[] = [
  {
    id: 'admin-src-mux-demo',
    title: 'Hoàng Hôn Cảng Biển Miền Trung',
    subtitle: 'Nguồn đối tác · HLS Adaptive',
    description: 'Luồng thử nghiệm độ phân giải thích ứng phục vụ kiểm duyệt trước khi phát hành.',
    category: 'documentary',
    categoryLabel: CATEGORY_LABELS.documentary,
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    resolution: '1080p',
    durationSec: 596,
    origin: 'Đối tác tích hợp',
    status: 'pending',
    createdAt: '2026-12-17T10:15:00Z',
  },
  {
    id: 'admin-src-bunny-mp4',
    title: 'Big Buck Bunny — Bản Phục Chế HD',
    subtitle: 'Nguồn trực tiếp · MP4 Stream',
    description: 'Phim hoạt hình mã nguồn mở dùng để kiểm tra phát trực tiếp trình duyệt.',
    category: 'cinema',
    categoryLabel: CATEGORY_LABELS.cinema,
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    resolution: '1080p',
    durationSec: 596,
    origin: 'Kho lưu trữ mở',
    status: 'pending',
    createdAt: '2026-12-17T10:40:00Z',
  },
  {
    id: 'admin-src-elephants-mp4',
    title: 'Giấc Mơ Cơ Khí — Phim Ngắn 3D',
    subtitle: 'Nguồn cộng đồng · MP4 Stream',
    description: 'Tác phẩm điện ảnh ngắn thử nghiệm dựng hình kỹ thuật số.',
    category: 'culture',
    categoryLabel: CATEGORY_LABELS.culture,
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
    resolution: '720p',
    durationSec: 653,
    origin: 'Kho lưu trữ mở',
    status: 'approved',
    createdAt: '2026-12-17T09:00:00Z',
  },
];

export function validateDirectStreamUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {valid: false, error: 'Vui lòng nhập URL phát video (HLS .m3u8 hoặc MP4).'};
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {valid: false, error: 'URL không đúng định dạng. Ví dụ: https://example.com/stream.m3u8'};
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {valid: false, error: 'Chỉ hỗ trợ giao thức http:// hoặc https://.'};
  }

  if (BLOCKED_TERMS_PATTERN.test(trimmed)) {
    return {valid: false, error: 'URL chứa từ khóa bị từ chối theo chính sách an toàn nội dung.'};
  }

  return {valid: true, normalizedUrl: parsed.toString()};
}

export type MediaStreamKind = 'hls' | 'mp4' | 'webm';

export interface StreamProbeResult {
  valid: boolean;
  kind?: MediaStreamKind;
  error?: string;
  message?: string;
  finalUrl?: string;
  status?: number;
}

const STREAM_VALIDATE_ENDPOINT = '/api/admin/video-sources/validate';

export async function probeDirectStreamUrl(
  rawUrl: string,
  options: {fetchImpl?: typeof fetch; endpoint?: string; signal?: AbortSignal} = {},
): Promise<StreamProbeResult> {
  const basic = validateDirectStreamUrl(rawUrl);
  if (!basic.valid || !basic.normalizedUrl) {
    return {valid: false, error: 'invalid_url', message: basic.error};
  }

  const fetcher = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetcher(options.endpoint ?? STREAM_VALIDATE_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({url: basic.normalizedUrl}),
      signal: options.signal,
    });
  } catch {
    return {
      valid: false,
      error: 'probe_unavailable',
      message: 'Không kết nối được dịch vụ kiểm tra URL media; nguồn chưa được nhập.',
    };
  }

  const payload = await response.json().catch(() => null) as
    (StreamProbeResult & {error?: string; message?: string}) | null;
  if (!response.ok) {
    const serverMessage = payload && typeof payload.message === 'string' ? payload.message : '';
    const serverError = payload && typeof payload.error === 'string' ? payload.error : 'probe_failed';
    if (response.status === 401) {
      return {valid: false, error: 'unauthorized', message: 'Phiên quản trị đã hết hạn; hãy đăng nhập lại để kiểm tra nguồn.'};
    }
    return {
      valid: false,
      error: serverError,
      message: serverMessage || 'Máy chủ không thể kiểm tra URL media này.',
    };
  }
  if (!payload || typeof payload.valid !== 'boolean') {
    return {valid: false, error: 'probe_failed', message: 'Máy chủ không trả về kết quả kiểm tra URL media.'};
  }
  return payload;
}

function normalizeCategory(raw: unknown): Exclude<MediaCategory, 'all'> {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'cinema' || lower === 'documentary' || lower === 'music' || lower === 'sports' || lower === 'culture') {
      return lower;
    }
    if (lower.includes('doc') || lower.includes('tài liệu')) return 'documentary';
    if (lower.includes('music') || lower.includes('âm nhạc')) return 'music';
    if (lower.includes('sport') || lower.includes('thể thao')) return 'sports';
    if (lower.includes('culture') || lower.includes('văn hóa')) return 'culture';
  }
  return 'cinema';
}

function parseMetadataObject(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function normalizeAdminMetadata(metadata: unknown, metadataJson?: unknown): Record<string, unknown> {
  return {...parseMetadataObject(metadataJson), ...parseMetadataObject(metadata)};
}

function collectMetadataValues(root: Record<string, unknown>): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 4 || value === null || value === undefined) return;
    if (typeof value === 'string') {
      const parsed = parseMetadataObject(value);
      if (Object.keys(parsed).length) visit(parsed, depth + 1);
      return;
    }
    if (typeof value !== 'object' || Array.isArray(value) || seen.has(value)) return;
    seen.add(value);
    const record = value as Record<string, unknown>;
    found.push(record);
    for (const key of ['metadata', 'asset', 'assets', 'media', 'video', 'image', 'images', 'artwork', 'poster', 'thumbnail', 'cover', 'preview', 'source', 'details']) {
      const nested = record[key];
      if (Array.isArray(nested)) nested.forEach((entry) => visit(entry, depth + 1));
      else visit(nested, depth + 1);
    }
  };
  visit(root, 0);
  return found;
}

export function resolveAdminPosterCandidates(
  source: Record<string, unknown>,
  metadata: Record<string, unknown> = {},
): string[] {
  const metadataRecords = collectMetadataValues(metadata);
  const records = [source, ...metadataRecords.slice(1).reverse(), ...metadataRecords.slice(0, 1)];
  const keys = [
    'thumbnail_url', 'thumbnailUrl', 'poster_url', 'posterUrl', 'cover_url', 'coverUrl',
    'image_url', 'imageUrl', 'poster', 'cover', 'thumbnail', 'image', 'artwork_url',
    'artworkUrl', 'preview_image_url', 'previewImageUrl', 'still_url', 'stillUrl',
  ];
  const urls: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === 'string' && /^https:\/\//i.test(value.trim()) && !urls.includes(value.trim())) {
      urls.push(value.trim());
    }
  };
  for (const record of records) {
    const role = String(record.type ?? record.role ?? record.kind ?? '').toLowerCase();
    if (/(poster|cover|thumbnail|image|artwork|still)/.test(role)) {
      add(record.url ?? record.src ?? record.secure_url ?? record.href);
    }
    for (const key of keys) {
      const value = record[key];
      add(value);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nested = value as Record<string, unknown>;
        add(nested.url ?? nested.src ?? nested.secure_url ?? nested.href);
      }
    }
  }
  const rawUid = metadata.stream_uid ?? metadata.streamUid ?? metadata.cloudflare_stream_uid ?? metadata.uid ??
    source.stream_uid ?? source.streamUid;
  const uid = typeof rawUid === 'string' ? rawUid.trim() : '';
  if (/^[a-zA-Z0-9_-]{8,128}$/.test(uid)) {
    add('https://videodelivery.net/' + encodeURIComponent(uid) + '/thumbnails/thumbnail.jpg?time=1s');
  }
  return urls;
}

export function resolveAdminPosterUrl(
  source: Record<string, unknown>,
  metadata: Record<string, unknown> = {},
): string {
  const metadataRecords = collectMetadataValues(metadata);
  const records = [source, ...metadataRecords.slice(1).reverse(), metadataRecords[0]].filter(Boolean) as Record<string, unknown>[];
  const posterKeys = [
    'thumbnail_url', 'thumbnailUrl', 'poster_url', 'posterUrl', 'cover_url', 'coverUrl',
    'image_url', 'imageUrl', 'poster', 'cover', 'thumbnail', 'image', 'artwork_url',
    'artworkUrl', 'preview_image_url', 'previewImageUrl', 'still_url', 'stillUrl',
  ];
  for (const record of records) {
    const role = String(record.type ?? record.role ?? record.kind ?? '').toLowerCase();
    const directImage = record.url ?? record.src ?? record.secure_url ?? record.href;
    if (/(poster|cover|thumbnail|image|artwork|still)/.test(role) &&
      typeof directImage === 'string' && /^https:\/\//i.test(directImage.trim())) return directImage.trim();
    for (const key of posterKeys) {
      const value = record[key];
      if (typeof value === 'string' && /^https:\/\//i.test(value.trim())) return value.trim();
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nested = value as Record<string, unknown>;
        for (const nestedKey of ['url', 'src', 'secure_url', 'href']) {
          const candidate = nested[nestedKey];
          if (typeof candidate === 'string' && /^https:\/\//i.test(candidate.trim())) return candidate.trim();
        }
      }
    }
  }

  const rawUid = metadata.stream_uid ?? metadata.streamUid ?? metadata.cloudflare_stream_uid ?? metadata.uid ??
    source.stream_uid ?? source.streamUid;
  let uid = typeof rawUid === 'string' ? rawUid.trim() : '';
  const rawStreamUrl = [source.stream_url, source.manifest_url, source.source_url, source.url]
    .find((value): value is string => typeof value === 'string' && /^https:\/\//i.test(value.trim())) || '';
  if (!uid && rawStreamUrl) {
    try {
      const parsed = new URL(rawStreamUrl);
      const trustedHost = parsed.hostname === 'videodelivery.net' ||
        parsed.hostname === 'cloudflarestream.com' ||
        /^customer-[a-z0-9-]+\.cloudflarestream\.com$/i.test(parsed.hostname);
      const firstPathSegment = parsed.pathname.split('/').filter(Boolean)[0] || '';
      if (trustedHost) uid = firstPathSegment;
    } catch {
      // An invalid stream URL cannot be used to infer a Cloudflare Stream poster.
    }
  }
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(uid)) return '';
  return 'https://videodelivery.net/' + encodeURIComponent(uid) + '/thumbnails/thumbnail.jpg?time=1s';
}


export function resolveAdminPlaybackUrl(
  source: Record<string, unknown>,
  metadata: Record<string, unknown> = {},
): string {
  const candidates: unknown[] = [
    source.stream_url, source.playback_url, source.manifest_url, source.source_url, source.url,
    metadata.stream_url, metadata.playback_url, metadata.manifest_url, metadata.source_manifest_url,
    metadata.source_url, metadata.url,
  ];
  for (const collection of [source.sources, metadata.sources]) {
    if (!Array.isArray(collection)) continue;
    for (const entry of collection) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const candidate = entry as Record<string, unknown>;
        candidates.push(candidate.url, candidate.playback_url, candidate.manifest_url);
      }
    }
  }
  const direct = candidates.find((value): value is string => {
    if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) return false;
    try {
      const parsed = new URL(value.trim());
      return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  });
  if (direct) return direct.trim();

  const provider = String(source.provider ?? metadata.provider ?? metadata.origin ?? '').toLowerCase();
  const cloudflareStream = provider.includes('cloudflare_stream') || provider === 'cloudflare' ||
    metadata.cloudflare_stream === true || metadata.cloudflareStream === true;
  if (!cloudflareStream) return '';
  const rawUid = metadata.stream_uid ?? metadata.streamUid ?? metadata.cloudflare_stream_uid ?? metadata.uid ??
    source.stream_uid ?? source.streamUid;
  const uid = typeof rawUid === 'string' ? rawUid.trim() : '';
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(uid)) return '';
  return 'https://videodelivery.net/' + encodeURIComponent(uid) + '/manifest/video.m3u8';
}

export function inferStreamTag(streamUrl: string): string {
  const lower = streamUrl.toLowerCase();
  if (lower.includes('.m3u8')) return 'HLS Adaptive';
  if (lower.includes('.mp4')) return 'MP4 Stream';
  if (lower.includes('.webm')) return 'WebM Stream';
  return 'Direct Stream';
}

export function createDirectStreamSource(input: {
  title: string;
  streamUrl: string;
  category?: Exclude<MediaCategory, 'all'>;
  resolution?: StreamQuality;
  status?: AdminSourceStatus;
  origin?: string;
}): {record?: AdminSourceRecord; error?: string} {
  const urlCheck = validateDirectStreamUrl(input.streamUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return {error: urlCheck.error};
  }

  const cleanTitle = input.title.trim() || 'Luồng video trực tiếp';
  if (BLOCKED_TERMS_PATTERN.test(cleanTitle)) {
    return {error: 'Tiêu đề chứa nội dung không phù hợp chính sách phê duyệt.'};
  }

  const category = input.category ?? 'cinema';
  const resolution = input.resolution ?? '1080p';
  const tag = inferStreamTag(urlCheck.normalizedUrl);

  return {
    record: {
      id: `admin-direct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      subtitle: `${CATEGORY_LABELS[category]} · ${tag}`,
      description: `Nguồn video phát trực tiếp được quản trị viên thêm (${tag}).`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      streamUrl: urlCheck.normalizedUrl,
      resolution,
      durationSec: 600,
      origin: input.origin ?? 'URL trực tiếp',
      status: input.status ?? 'pending',
      createdAt: new Date().toISOString(),
    },
  };
}

export function adminSourceToMediaItem(src: AdminSourceRecord): MediaItem {
  const tag = inferStreamTag(src.streamUrl);
  return {
    id: src.id,
    title: src.title,
    subtitle: src.subtitle,
    description: src.description,
    category: src.category,
    categoryLabel: src.categoryLabel,
    durationSec: src.durationSec,
    views: 0,
    year: 2026,
    resolution: src.resolution,
    hlsTag: tag,
    director: src.origin,
    thumbnail: src.thumbnailUrl || null,
    accentGradient: 'from-rose-950/60 via-[#1e1e22] to-[#161618]',
    streamUrl: src.streamUrl,
  };
}

export function setAdminSourceStatus(
  sources: AdminSourceRecord[],
  id: string,
  status: AdminSourceStatus
): AdminSourceRecord[] {
  return sources.map((item) => (item.id === id ? {...item, status} : item));
}

export function removeAdminSource(sources: AdminSourceRecord[], id: string): AdminSourceRecord[] {
  return sources.filter((item) => item.id !== id);
}

export function approveAllPendingSources(sources: AdminSourceRecord[]): AdminSourceRecord[] {
  return sources.map((item) => (item.status === 'pending' ? {...item, status: 'approved'} : item));
}

export function getApprovedMediaItems(sources: AdminSourceRecord[]): MediaItem[] {
  return sources.filter((item) => item.status === 'approved').map(adminSourceToMediaItem);
}

export function parseAdminCandidateImport(
  rawText: string,
  fileName: string
): {
  records: AdminSourceRecord[];
  blockedCount: number;
  invalidCount: number;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Tệp nguồn không đúng định dạng JSON.');
  }

  const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? parsed as Record<string, unknown> : {};
  const nestedData = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? root.data as Record<string, unknown> : {};
  const rawList = Array.isArray(parsed) ? parsed
    : Array.isArray(root.items) ? root.items
    : Array.isArray(root.videos) ? root.videos
    : Array.isArray(root.catalog) ? root.catalog
    : Array.isArray(root.results) ? root.results
    : Array.isArray(root.list) ? root.list
    : Array.isArray(root.records) ? root.records
    : Array.isArray(root.data) ? root.data
    : Array.isArray(nestedData.items) ? nestedData.items
    : Array.isArray(nestedData.videos) ? nestedData.videos
    : Array.isArray(nestedData.results) ? nestedData.results
    : null;

  if (!Array.isArray(rawList)) {
    throw new Error('Tệp JSON cần là mảng hoặc chứa items, videos, results, list, records hoặc data.items.');
  }

  const readText = (obj: Record<string, unknown>, keys: string[]): string => {
    for (const key of keys) {
      const value = obj[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    }
    return '';
  };
  const safeHttps = (value: string): string => {
    if (!/^https:\/\//i.test(value)) return '';
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
        ? url.toString() : '';
    } catch {
      return '';
    }
  };

  const records: AdminSourceRecord[] = [];
  let blockedCount = 0;
  let invalidCount = 0;

  rawList.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      invalidCount += 1;
      return;
    }
    const obj = entry as Record<string, unknown>;
    const title = readText(obj, ['title', 'name', 'vod_name', 'video_title', 'subject']);
    if (!title) {
      invalidCount += 1;
      return;
    }

    const description = readText(obj, ['description', 'vod_content', 'content', 'desc', 'summary']);
    const subtitle = readText(obj, ['subtitle', 'sub_title', 'tagline']);
    const rawCategory = readText(obj, ['category', 'category_name', 'type_name', 'vod_class', 'genre', 'type']);
    const category = normalizeCategory(rawCategory);
    const rawUrl = readText(obj, [
      'playback_url', 'stream_url', 'streamUrl', 'manifest_url', 'source_url', 'video_url', 'videoUrl', 'url',
    ]);
    const streamUrl = safeHttps(rawUrl);
    const rawPoster = readText(obj, [
      'thumbnail_url', 'thumbnailUrl', 'poster_url', 'posterUrl', 'cover_url', 'coverUrl',
      'image_url', 'imageUrl', 'vod_pic', 'poster', 'cover', 'thumbnail',
    ]);
    const thumbnailUrl = safeHttps(rawPoster);
    const textCheck = [
      title, subtitle, description, rawCategory, rawUrl,
      readText(obj, ['tags', 'tag', 'keywords', 'vod_tag']),
    ].join(' ');
    if (BLOCKED_TERMS_PATTERN.test(textCheck)) {
      blockedCount += 1;
      return;
    }

    const idRaw = readText(obj, ['id', 'external_id', 'vod_id', 'source_id', 'uuid']) ||
      `import-${fileName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 32)}-${idx}`;
    const resolutionRaw = readText(obj, ['resolution', 'quality']).toLowerCase();
    const resolution: StreamQuality =
      resolutionRaw === '720p' || resolutionRaw === '480p' ? resolutionRaw : '1080p';
    const durationRaw = readText(obj, ['duration_seconds', 'durationSec', 'duration', 'vod_duration', 'time_length']);
    const durationNumber = Number(durationRaw);
    const provider = readText(obj, ['provider', 'source', 'origin', 'source_name']) || fileName;
    const liveText = [title, subtitle, rawCategory].join(' ');
    const isLive = obj.is_live === true || obj.isLive === true ||
      /\b(live|livestream)\b|trực tiếp|phát trực tiếp/i.test(liveText) ||
      /\/live-bvc\/|\/live\//i.test(streamUrl);

    records.push({
      id: `admin-${idRaw}`,
      title,
      subtitle: subtitle || `${CATEGORY_LABELS[category]} · ${streamUrl ? inferStreamTag(streamUrl) : 'Metadata chờ nguồn phát'}`,
      description: description || `Metadata nhập từ ${fileName}; nguồn phát cần được bổ sung riêng nếu chưa có.`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      streamUrl,
      ...(thumbnailUrl ? {thumbnailUrl, storedThumbnailUrl: thumbnailUrl} : {}),
      resolution,
      durationSec: Number.isFinite(durationNumber) && durationNumber > 0 ? durationNumber : 0,
      origin: provider,
      status: 'pending',
      isLive,
      createdAt: new Date().toISOString(),
    });
  });

  return {records, blockedCount, invalidCount};
}
