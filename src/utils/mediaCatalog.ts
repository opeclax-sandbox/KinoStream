export type MediaCategory =
  | 'all'
  | 'cinema'
  | 'documentary'
  | 'music'
  | 'sports'
  | 'culture';

export type SortMode = 'featured' | 'views' | 'duration';

const THUMBNAIL_FIELDS = [
  'thumbnail_url', 'thumbnailUrl', 'thumbnail', 'poster_url', 'posterUrl',
  'poster_image_url', 'posterImageUrl', 'poster', 'cover_url', 'coverUrl',
  'cover_image_url', 'coverImageUrl', 'cover', 'image_url', 'imageUrl',
  'artwork_url', 'artworkUrl', 'artwork', 'image',
] as const;

function metadataRecord(record: Record<string, unknown>): Record<string, unknown> {
  if (record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)) {
    return record.metadata as Record<string, unknown>;
  }
  if (typeof record.metadata_json === 'string') {
    try {
      const parsed: unknown = JSON.parse(record.metadata_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch { /* malformed provider metadata is ignored */ }
  }
  return {};
}

export function getMediaThumbnail(record: Record<string, unknown>): string | null {
  const metadata = metadataRecord(record);
  for (const source of [record, metadata]) {
    for (const field of THUMBNAIL_FIELDS) {
      const value = source[field];
      if (typeof value !== 'string' || !value.trim()) continue;
      try {
        const url = new URL(value.trim());
        if (url.protocol === 'https:') return url.toString();
      } catch { /* only absolute HTTPS image URLs are accepted */ }
    }
  }
  return null;
}

export type StreamQuality = '1080p' | '720p' | '480p';

export function isLiveMediaRecord(record: Record<string, unknown>): boolean {
  const metadata: Record<string, unknown> = record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
    ? record.metadata as Record<string, unknown>
    : typeof record.metadata_json === 'string'
      ? (() => { try { const value: unknown = JSON.parse(record.metadata_json as string); return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; } catch { return {}; } })()
      : {};
  const sources = [record, metadata];
  const truthy = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true';
  const liveFlags = ['isLive', 'is_live', 'live', 'is_live_stream', 'isLiveStream', 'live_enabled'];
  if (sources.some((source) => liveFlags.some((key) => truthy(source[key])))) return true;

  const liveMarkers = new Set(['live', 'livestream', 'live_stream', 'stream_live', 'telegram_live', 'đang_live', 'streaming', 'on_air']);
  const fields = ['type', 'kind', 'media_type', 'content_type', 'stream_type', 'playback_type', 'status', 'category', 'categoryLabel', 'subtitle', 'director', 'room_type', 'live_status'];
  return sources.some((source) => fields.some((key) => {
    const value = source[key];
    if (typeof value !== 'string') return false;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    return liveMarkers.has(normalized) || normalized.includes('telegram_live') || normalized === 'đang_live';
  }));
}

/**
 * Returns the next configured source index, or null when the current source
 * is the last usable candidate. Playback health is determined by the player.
 */
export function nextPlaybackSourceIndex(currentIndex: number, sourceCount: number): number | null {
  if (!Number.isInteger(currentIndex) || !Number.isInteger(sourceCount) || sourceCount <= 0) return null;
  const nextIndex = currentIndex + 1;
  return nextIndex >= 0 && nextIndex < sourceCount ? nextIndex : null;
}

export interface PlaybackSource {
  url: string;
  type?: string;
  label?: string;
}

/**
 * Builds a safe, ordered playback candidate list from an API response.
 * The primary URL is optional when the API supplies one or more valid sources.
 */
export function normalizePlaybackSources(primary: unknown, candidates: unknown): PlaybackSource[] {
  const isSafeHttpsUrl = (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
      return false;
    }
  };

  const sources: PlaybackSource[] = [];
  const seen = new Set<string>();
  const append = (url: unknown, type?: unknown, label?: unknown) => {
    if (!isSafeHttpsUrl(url) || seen.has(url)) return;
    seen.add(url);
    sources.push({
      url,
      ...(typeof type === 'string' ? {type} : {}),
      ...(typeof label === 'string' ? {label} : {}),
    });
  };

  append(primary, undefined, 'Nguồn chính');
  if (Array.isArray(candidates)) {
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
      const source = candidate as Record<string, unknown>;
      append(source.url, source.type, source.label);
    }
  }
  return sources;
}

export interface MediaItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category: Exclude<MediaCategory, 'all'>;
  categoryLabel: string;
  durationSec: number;
  views: number;
  year: number;
  resolution: StreamQuality;
  hlsTag: string;
  director: string;
  thumbnail: string | null;
  accentGradient: string;
  featured?: boolean;
  streamUrl?: string;
  streamSources?: PlaybackSource[];
  groupTitle?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
}

export const CATEGORY_OPTIONS: Array<{id: MediaCategory; label: string}> = [
  {id: 'all', label: 'Tất cả'},
  {id: 'cinema', label: 'Điện ảnh'},
  {id: 'documentary', label: 'Tài liệu'},
  {id: 'music', label: 'Âm nhạc'},
  {id: 'sports', label: 'Thể thao'},
  {id: 'culture', label: 'Văn hóa'},
];

export const MEDIA_CATALOG: MediaItem[] = [
  {
    id: 'tokyo-lantern-rain',
    title: 'Đêm Mưa Phố Đèn Lồng',
    subtitle: 'Phim ngắn 35mm · Ghi hình trực tiếp tại Tokyo',
    description:
      'Hành trình thị giác qua những con hẻm nhỏ rực ánh đèn lồng sau cơn mưa đầu mùa, nơi nhịp sống về đêm hòa cùng âm thanh phố thị.',
    category: 'cinema',
    categoryLabel: 'Điện ảnh',
    durationSec: 1455,
    views: 128400,
    year: 2026,
    resolution: '1080p',
    hlsTag: 'HLS 60fps',
    director: 'Minh Khôi',
    thumbnail: '/src/assets/images/hero_cinema_tokyo_1797535027383.jpg',
    accentGradient: 'from-amber-950/80 via-[#1e1e22] to-[#161618]',
    featured: true,
  },
  {
    id: 'nordic-fjord-voyage',
    title: 'Hải Trình Vịnh Băng Bắc Âu',
    subtitle: 'Tài liệu thám hiểm · Tập 01: Vượt sóng Fjord',
    description:
      'Theo chân đoàn nghiên cứu hải dương học trên con tàu phá băng vượt qua các hẻm núi đá dựng đứng và màn sương bình minh vùng Bắc Cực.',
    category: 'documentary',
    categoryLabel: 'Tài liệu',
    durationSec: 2540,
    views: 94200,
    year: 2026,
    resolution: '1080p',
    hlsTag: 'HLS HDR',
    director: 'Hải Đăng',
    thumbnail: '/src/assets/images/hero_ocean_expedition_1797535027299.jpg',
    accentGradient: 'from-slate-800/80 via-[#1e1e22] to-[#161618]',
    featured: true,
  },
  {
    id: 'analog-studio-session',
    title: 'Phiên Thu Âm Băng Từ Mộc',
    subtitle: 'Âm nhạc nguyên bản · Phòng thu số 04',
    description:
      'Buổi trình diễn trực tiếp chỉ với micro đèn điện tử cổ điển, guitar gỗ và bàn trộn analog ấm áp không qua xử lý số.',
    category: 'music',
    categoryLabel: 'Âm nhạc',
    durationSec: 1128,
    views: 61500,
    year: 2026,
    resolution: '1080p',
    hlsTag: 'Audio 24-bit',
    director: 'Thảo Vy',
    thumbnail: '/src/assets/images/card_acoustic_session_1797535026141.jpg',
    accentGradient: 'from-orange-950/70 via-[#1e1e22] to-[#161618]',
    featured: true,
  },
  {
    id: 'alpine-ridge-dawn',
    title: 'Đường Chạy Trên Biển Mây',
    subtitle: 'Thể thao mạo hiểm · Đỉnh cao 3.200m',
    description:
      'Ghi lại khoảnh khắc vận động viên chạy địa hình vượt qua sống núi đá cheo leo khi mặt trời ló dạng trên tầng mây trắng.',
    category: 'sports',
    categoryLabel: 'Thể thao',
    durationSec: 945,
    views: 83900,
    year: 2026,
    resolution: '1080p',
    hlsTag: 'HLS 60fps',
    director: 'Quốc Bảo',
    thumbnail: '/src/assets/images/card_mountain_trail_1797535027919.jpg',
    accentGradient: 'from-amber-900/70 via-[#1e1e22] to-[#161618]',
  },
  {
    id: 'brutalist-sunlight-hall',
    title: 'Ánh Sáng Và Bê Tông Thô',
    subtitle: 'Kiến trúc nghệ thuật · Bảo tàng đương đại',
    description:
      'Khảo sát cách các khối bê tông tối giản tương tác với vệt nắng xiên buổi chiều tạo nên không gian tĩnh lặng đầy chiều sâu.',
    category: 'culture',
    categoryLabel: 'Văn hóa',
    durationSec: 780,
    views: 42300,
    year: 2025,
    resolution: '720p',
    hlsTag: 'HLS Adaptive',
    director: 'Lan Anh',
    thumbnail: '/src/assets/images/card_architecture_museum_1797535028090.jpg',
    accentGradient: 'from-stone-800/80 via-[#1e1e22] to-[#161618]',
  },
  {
    id: 'night-market-flame',
    title: 'Ngọn Lửa Chợ Đêm Phương Đông',
    subtitle: 'Văn hóa ẩm thực · Nghề bếp truyền thống',
    description:
      'Câu chuyện về những nghệ nhân đứng bếp thâu đêm, giữ lửa truyền thống giữa khu chợ ẩm thực náo nhiệt ánh đèn vàng.',
    category: 'culture',
    categoryLabel: 'Văn hóa',
    durationSec: 1320,
    views: 110600,
    year: 2026,
    resolution: '1080p',
    hlsTag: 'HLS Adaptive',
    director: 'Hoàng Nam',
    thumbnail: '/src/assets/images/card_culinary_night_1797535028660.jpg',
    accentGradient: 'from-rose-950/70 via-[#1e1e22] to-[#161618]',
  },
  {
    id: 'midnight-rail-dispatch',
    title: 'Chuyến Tàu Đêm Xuyên Đèo',
    subtitle: 'Tài liệu ngắn · Tuyến đường sắt cổ',
    description:
      'Theo chân người lái tàu trực đêm qua những cung đường đèo sương mù, lắng nghe tiếng bánh sắt đều đặn trên đường ray.',
    category: 'documentary',
    categoryLabel: 'Tài liệu',
    durationSec: 1680,
    views: 37400,
    year: 2025,
    resolution: '720p',
    hlsTag: 'HLS Adaptive',
    director: 'Đức Thịnh',
    thumbnail: null,
    accentGradient: 'from-zinc-800 via-[#202026] to-[#161618]',
  },
  {
    id: 'late-night-vinyl-archive',
    title: 'Kho Đĩa Than Phố Cổ',
    subtitle: 'Âm nhạc & Ký ức · Phóng sự 16mm',
    description:
      'Gặp gỡ người lưu giữ hơn bốn nghìn bản thu đĩa than quý hiếm và hành trình phục chế âm thanh nguyên bản.',
    category: 'music',
    categoryLabel: 'Âm nhạc',
    durationSec: 890,
    views: 29800,
    year: 2025,
    resolution: '1080p',
    hlsTag: 'Audio 24-bit',
    director: 'Ngọc Diệp',
    thumbnail: null,
    accentGradient: 'from-rose-950/50 via-[#202026] to-[#161618]',
  },
];

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatCompactViews(views: number): string {
  if (views >= 1_000_000) {
    return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M lượt xem`;
  }
  if (views >= 1_000) {
    return `${(views / 1_000).toFixed(1).replace(/\.0$/, '')}K lượt xem`;
  }
  return `${views} lượt xem`;
}

export function filterAndSortMedia(
  items: MediaItem[],
  options: {
    category: MediaCategory;
    query: string;
    sort: SortMode;
    onlySavedIds?: string[];
  }
): MediaItem[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  let result = items.filter((item) => {
    if (options.onlySavedIds && !options.onlySavedIds.includes(item.id)) {
      return false;
    }
    if (options.category !== 'all' && item.category !== options.category) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    const haystack = `${item.title} ${item.subtitle} ${item.categoryLabel} ${item.director}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  if (options.sort === 'views') {
    result = [...result].sort((a, b) => b.views - a.views);
  } else if (options.sort === 'duration') {
    result = [...result].sort((a, b) => b.durationSec - a.durationSec);
  } else {
    result = [...result].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  }

  return result;
}

export function toggleSavedId(savedIds: string[], targetId: string): string[] {
  if (savedIds.includes(targetId)) {
    return savedIds.filter((id) => id !== targetId);
  }
  return [targetId, ...savedIds];
}

export function formatSharePayload(inviteCode: string, activeVideoId?: string): {
  code: string;
  url: string;
  label: string;
} {
  const cleanCode = inviteCode.trim().toUpperCase() || 'KINO-8829';
  const baseUrl = 'https://kinostream.app/watch';
  const url = activeVideoId
    ? `${baseUrl}/${activeVideoId}?ref=${cleanCode}`
    : `${baseUrl}?ref=${cleanCode}`;
  return {
    code: cleanCode,
    url,
    label: 'Quét mã để mở trên di động',
  };
}
