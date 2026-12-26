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
  sourcePageUrl?: string;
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
  // playback_url is the canonical player target. source_url is provenance and
  // often points to a landing page, redirect, or app download rather than media.
  const isHttps = (value: unknown): value is string => {
    if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) return false;
    try {
      const parsed = new URL(value.trim());
      return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  };
  const directMediaPath = (value: unknown): value is string => {
    if (!isHttps(value)) return false;
    try {
      return /\.(m3u8?|mp4|m4v|webm|mov|mpd)(?:$|[?#])/i.test(new URL(value.trim()).pathname + new URL(value.trim()).search);
    } catch {
      return false;
    }
  };

  // Explicit playback/manifest fields may contain signed URLs without a file
  // extension. Generic source_url/url fields are accepted only when their path
  // identifies a media resource; a normal webpage is never a playback target.
  const explicitPlaybackCandidates: unknown[] = [source.playback_url, metadata.playback_url];
  const directManifestCandidates: unknown[] = [
    source.stream_url, metadata.stream_url,
    source.manifest_url, metadata.manifest_url, metadata.source_manifest_url,
  ];
  for (const collection of [source.sources, metadata.sources]) {
    if (!Array.isArray(collection)) continue;
    for (const entry of collection) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const candidate = entry as Record<string, unknown>;
        explicitPlaybackCandidates.push(candidate.playback_url);
        directManifestCandidates.push(candidate.manifest_url, candidate.url);
      }
    }
  }
  const explicitPlayback = explicitPlaybackCandidates.find(isHttps);
  if (explicitPlayback) return explicitPlayback.trim();

  const explicitManifest = directManifestCandidates.find(directMediaPath);
  if (explicitManifest) return explicitManifest.trim();

  const pageOrGenericCandidates = [
    source.source_url, source.url, metadata.source_url, metadata.url,
  ];
  const direct = pageOrGenericCandidates.find(directMediaPath);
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
    thumbnail: null,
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

type M3uChannel = {id: string; name: string; group: string; groupLabel: string; protocol: string; streamUrl: string};

function parseM3uPlaylist(rawText: string): M3uChannel[] {
  const lines = rawText.replace(/^\\uFEFF/, '').split(/\\r?\\n/).map((line) => line.trim());
  const channels: M3uChannel[] = [];
  let info = '';
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      info = line;
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!info) continue;
    const comma = info.indexOf(',');
    const attributes = comma >= 0 ? info.slice(0, comma) : info;
    const name = (comma >= 0 ? info.slice(comma + 1).trim() : '').slice(0, 180) || 'Video chưa đặt tên';
    const group = attributes.match(/group-title="([^"]*)"/i)?.[1]?.trim() || '';
    const tvgId = attributes.match(/tvg-id="([^"]*)"/i)?.[1]?.trim() || '';
    const checked = validateDirectStreamUrl(line);
    if (checked.valid && checked.normalizedUrl) {
      const id = (tvgId || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || String(channels.length + 1);
      channels.push({
        id: id + '-' + String(channels.length + 1),
        name,
        group,
        groupLabel: group || 'Danh sách phát',
        protocol: /\\.m3u8?(?:$|[?#])/i.test(checked.normalizedUrl) ? 'HLS' : 'VOD',
        streamUrl: checked.normalizedUrl,
      });
    }
    info = '';
  }
  return channels;
}

function parseCsvRows(rawText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = rawText.replace(/^\uFEFF/, '');
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === '"') {
      if (quoted && input[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(field); field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      row.push(field); field = '';
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

function parseCsnCsvCandidates(rawText: string, fileName: string): {
  records: AdminSourceRecord[];
  blockedCount: number;
  invalidCount: number;
} {
  const rows = parseCsvRows(rawText);
  if (rows.length < 2) throw new Error('CSV không có dòng dữ liệu.');
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, '').toLowerCase());
  const column = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const namedTitleIndex = column('tiêu đề', 'title');
  const titleIndex = namedTitleIndex >= 0 ? namedTitleIndex : column('mục', 'name');
  const pageIndex = column('url gốc', 'url cuối', 'source_url', 'page_url');
  const playbackIndex = column('link phát trực tiếp', 'playback_url', 'playbackurl', 'direct_url');
  if (titleIndex < 0 || playbackIndex < 0) {
    throw new Error('CSV cần có cột Tiêu đề và Link phát trực tiếp. Không dùng URL gốc hoặc URL cuối làm link phát.');
  }

  const records: AdminSourceRecord[] = [];
  let blockedCount = 0;
  let invalidCount = 0;
  rows.slice(1).forEach((cells, index) => {
    const title = (cells[titleIndex] || '').trim();
    const playbackUrl = (cells[playbackIndex] || '').trim();
    if (!title || !playbackUrl) { invalidCount += 1; return; }
    const checked = validateDirectStreamUrl(playbackUrl);
    let directMedia = false;
    try {
      const parsed = new URL(checked.normalizedUrl || '');
      directMedia = checked.valid && parsed.protocol === 'https:' &&
        /\.(m3u8?|mp4|m4v|webm|mov|mpd)$/i.test(parsed.pathname);
    } catch { directMedia = false; }
    // Landing pages, redirects and app-download URLs are not VOD playback URLs.
    if (!directMedia) { invalidCount += 1; return; }
    if (BLOCKED_TERMS_PATTERN.test(title + ' ' + playbackUrl)) { blockedCount += 1; return; }
    const sourcePageUrl = pageIndex >= 0 ? (cells[pageIndex] || '').trim() : '';
    records.push({
      id: 'csn-' + String(index + 1),
      title,
      subtitle: '51福利导航 · Csn · Chờ phân loại',
      description: 'Nguồn media trực tiếp trích từ cột Link phát trực tiếp của ' + fileName +
        '. Trang nguồn: ' + (sourcePageUrl || 'không có') +
        '. Chưa có ảnh bìa và chưa có bằng chứng xác minh quyền phát hành.',
      category: 'cinema',
      categoryLabel: 'Chờ phân loại',
      streamUrl: checked.normalizedUrl as string,
      sourcePageUrl: (() => { try { const page = new URL(sourcePageUrl); return page.protocol === 'https:' ? page.toString() : undefined; } catch { return undefined; } })(),
      resolution: '1080p',
      durationSec: 0,
      origin: fileName,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
  });
  return {records, blockedCount, invalidCount};
}

export function parseAdminCandidateImport(
  rawText: string,
  fileName: string
): {
  records: AdminSourceRecord[];
  blockedCount: number;
  invalidCount: number;
} {
  const lowerName = fileName.toLowerCase();
  if (/\\.(xlsx?|xlsm)$/i.test(lowerName)) {
    throw new Error('Tệp Excel cần được xuất thành CSV UTF-8 trước khi nhập. Chỉ cột Link phát trực tiếp có URL media thật mới được đưa vào hàng chờ.');
  }
  if (lowerName.endsWith('.csv')) return parseCsnCsvCandidates(rawText, fileName);
  if (lowerName.endsWith('.txt') && !rawText.trim().startsWith('#EXTM3U')) {
    throw new Error('Tệp TXT dạng danh sách liên kết không được nhập trực tiếp. Liên kết trang trung gian, chuyển hướng hoặc trang tải ứng dụng không phải URL phát video.');
  }
  if (lowerName.endsWith('.m3u') || lowerName.endsWith('.m3u8') || rawText.trim().startsWith('#EXTM3U')) {
    const channels = parseM3uPlaylist(rawText);
    const records: AdminSourceRecord[] = [];
    let blockedCount = 0;
    for (const ch of channels) {
      if (BLOCKED_TERMS_PATTERN.test(`${ch.name} ${ch.group} ${ch.streamUrl}`)) {
        blockedCount += 1;
        continue;
      }
      records.push({
        id: `admin-m3u-${ch.id}`,
        title: ch.name,
        subtitle: `${ch.groupLabel} · ${ch.protocol}`,
        description: `Nguồn nhập từ danh sách M3U (${fileName}) chờ phê duyệt.`,
        category: 'sports',
        categoryLabel: ch.groupLabel,
        streamUrl: ch.streamUrl,
        resolution: '1080p',
        durationSec: 600,
        origin: fileName,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
    }
    return {records, blockedCount, invalidCount: 0};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Tệp nguồn không đúng định dạng JSON.');
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? ((parsed as Record<string, unknown>).items ??
         (parsed as Record<string, unknown>).videos ??
         (parsed as Record<string, unknown>).catalog ??
         (parsed as Record<string, unknown>).data)
      : null;

  if (!Array.isArray(rawList)) {
    throw new Error('Tệp JSON cần là mảng hoặc đối tượng chứa trường "items".');
  }

  const records: AdminSourceRecord[] = [];
  let blockedCount = 0;
  let invalidCount = 0;

  rawList.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      invalidCount += 1;
      return;
    }
    const obj = entry as Record<string, unknown>;
    const rawTitle = typeof obj.title === 'string' ? obj.title : obj.name;
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    const rawUrl = obj.playback_url ?? obj.manifest_url ?? obj.streamUrl ?? obj.url;
    const streamUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';

    if (!title || !/^https?:\/\//i.test(streamUrl)) {
      invalidCount += 1;
      return;
    }

    const textCheck = [title, obj.subtitle, obj.description, obj.category, streamUrl, obj.tags]
      .filter((v): v is string => typeof v === 'string')
      .join(' ');
    if (BLOCKED_TERMS_PATTERN.test(textCheck)) {
      blockedCount += 1;
      return;
    }

    const rawCategory = typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : '';
    const knownCategory = ['cinema', 'documentary', 'music', 'sports', 'culture'].includes(rawCategory) ||
      ['doc', 'tài liệu', 'music', 'âm nhạc', 'sport', 'thể thao', 'culture', 'văn hóa'].some((term) => rawCategory.includes(term));
    if (!knownCategory) {
      invalidCount += 1;
      return;
    }
    const category = normalizeCategory(obj.category);
    const idRaw = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `import-${Date.now()}-${idx}`;
    const resolution: StreamQuality =
      obj.resolution === '720p' || obj.resolution === '480p' ? obj.resolution : '1080p';

    records.push({
      id: `admin-${idRaw}`,
      title,
      subtitle:
        typeof obj.subtitle === 'string' && obj.subtitle.trim()
          ? obj.subtitle.trim()
          : `${CATEGORY_LABELS[category]} · ${inferStreamTag(streamUrl)}`,
      description:
        typeof obj.description === 'string' && obj.description.trim()
          ? obj.description.trim()
          : `Nguồn nhập từ ${fileName} đang chờ kiểm duyệt.`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      streamUrl,
      resolution,
      durationSec: Number(obj.durationSec ?? obj.duration ?? 600) || 600,
      origin: fileName,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
  });

  return {records, blockedCount, invalidCount};
}
