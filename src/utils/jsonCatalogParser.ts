import {MediaCategory, MediaItem, StreamQuality} from './mediaCatalog';

export interface JsonImportResult {
  items: MediaItem[];
  skippedUnapproved: number;
  skippedUnsafe: number;
  skippedInvalid: number;
}

const VALID_CATEGORIES = new Set<Exclude<MediaCategory, 'all'>>([
  'cinema',
  'documentary',
  'music',
  'sports',
  'culture',
]);

const CATEGORY_LABELS: Record<Exclude<MediaCategory, 'all'>, string> = {
  cinema: 'Điện ảnh',
  documentary: 'Tài liệu',
  music: 'Âm nhạc',
  sports: 'Thể thao',
  culture: 'Văn hóa',
};

const BLOCKED_TERMS_PATTERN =
  /(\bporn\b|\bxxx\b|\bnsfw\b|\bhentai\b|\bincest\b|\brape\b|迷奸|强奸|乱伦|色情|成人片|无码|偷拍|中出)/i;

function normalizeCategory(raw: unknown): Exclude<MediaCategory, 'all'> {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (VALID_CATEGORIES.has(lower as Exclude<MediaCategory, 'all'>)) {
      return lower as Exclude<MediaCategory, 'all'>;
    }
    if (lower.includes('doc') || lower.includes('tài liệu')) return 'documentary';
    if (lower.includes('music') || lower.includes('âm nhạc')) return 'music';
    if (lower.includes('sport') || lower.includes('thể thao')) return 'sports';
    if (lower.includes('culture') || lower.includes('văn hóa')) return 'culture';
  }
  return 'cinema';
}

function normalizeResolution(raw: unknown): StreamQuality {
  if (raw === '720p' || raw === '480p' || raw === '1080p') {
    return raw;
  }
  if (typeof raw === 'string') {
    if (raw.includes('720')) return '720p';
    if (raw.includes('480')) return '480p';
  }
  return '1080p';
}

export function isCompliantCatalogEntry(entry: Record<string, unknown>): {
  ok: boolean;
  reason?: 'unapproved' | 'unsafe' | 'needs_review' | 'blocked_18_plus';
} {
  const rights = typeof entry.rights_status === 'string' ? entry.rights_status.trim().toLowerCase() : '';
  const pub =
    typeof entry.publication_status === 'string' ? entry.publication_status.trim().toLowerCase() : '';

  // Missing or ambiguous approval metadata is not proof of permission to publish.
  if (!['approved', 'cleared', 'licensed'].includes(rights)) {
    return {ok: false, reason: 'unapproved'};
  }
  if (!['published', 'public', 'active'].includes(pub)) {
    return {ok: false, reason: 'unapproved'};
  }
  const category = typeof entry.category === 'string' ? entry.category.trim().toLowerCase() : '';
  if (!VALID_CATEGORIES.has(category as Exclude<MediaCategory, 'all'>)) {
    return {ok: false, reason: 'needs_review'};
  }
  const evidenceRefs = [
    entry.distribution_evidence_ref,
    entry.age_evidence_ref,
    entry.consent_evidence_ref,
  ];
  const evidenceFlags = [
    entry.distribution_rights_verified,
    entry.age_verified,
    entry.consent_verified,
  ];
  const validUntil = typeof entry.valid_until === 'string' ? Date.parse(entry.valid_until) : NaN;
  if (
    evidenceFlags.some((flag) => flag !== true) ||
    evidenceRefs.some((ref) => typeof ref !== 'string' || !ref.trim()) ||
    entry.verification_method !== 'server_evidence_verifier' ||
    typeof entry.verification_attestation_id !== 'string' || !entry.verification_attestation_id.trim() ||
    !Number.isFinite(validUntil) ||
    validUntil <= Date.now()
  ) {
    return {ok: false, reason: 'needs_review'};
  }

  const textForSafety = [
    entry.title,
    entry.name,
    entry.subtitle,
    entry.description,
    entry.category,
    Array.isArray(entry.tags) ? entry.tags.join(' ') : entry.tags,
  ]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');

  if (hasChildSexualSafetySignal(entry, textForSafety)) {
    return {ok: false, reason: 'blocked_18_plus'};
  }
  if (BLOCKED_TERMS_PATTERN.test(textForSafety)) {
    return {ok: false, reason: 'unsafe'};
  }

  return {ok: true};
}

export function parseCompliantJsonCatalog(rawText: string): JsonImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Tệp JSON không đúng cú pháp.');
  }

  let rawList: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidate = obj.items ?? obj.videos ?? obj.catalog ?? obj.data;
    if (Array.isArray(candidate)) {
      rawList = candidate;
    }
  }

  if (!rawList) {
    throw new Error('Tệp JSON cần là mảng video hoặc đối tượng chứa trường "items".');
  }

  const items: MediaItem[] = [];
  const seenIds = new Set<string>();
  let skippedUnapproved = 0;
  let skippedUnsafe = 0;
  let skippedInvalid = 0;

  rawList.forEach((rawEntry, index) => {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      skippedInvalid += 1;
      return;
    }

    const entry = rawEntry as Record<string, unknown>;
    const titleRaw = typeof entry.title === 'string' ? entry.title : entry.name;
    const title = typeof titleRaw === 'string' ? titleRaw.trim() : '';

    if (!title) {
      skippedInvalid += 1;
      return;
    }

    const compliance = isCompliantCatalogEntry(entry);
    if (!compliance.ok) {
      if (compliance.reason === 'unsafe' || compliance.reason === 'blocked_18_plus') {
        skippedUnsafe += 1;
      } else {
        skippedUnapproved += 1;
      }
      return;
    }

    const category = normalizeCategory(entry.category);
    const rawId = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `custom-${index + 1}`;
    let id = rawId;
    while (seenIds.has(id)) {
      id = `${rawId}-${index + 1}`;
    }
    seenIds.add(id);

    const playbackRaw = entry.playback_url ?? entry.streamUrl ?? entry.url;
    const streamUrl =
      typeof playbackRaw === 'string' && /^https?:\/\//i.test(playbackRaw.trim())
        ? playbackRaw.trim()
        : undefined;

    const thumbRaw = entry.thumbnail ?? entry.poster ?? entry.cover;
    const thumbnail =
      typeof thumbRaw === 'string' && (/^https?:\/\//i.test(thumbRaw.trim()) || thumbRaw.trim().startsWith('/'))
        ? thumbRaw.trim()
        : null;

    const durationRaw = Number(entry.durationSec ?? entry.duration ?? 900);
    const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.floor(durationRaw) : 900;

    const viewsRaw = Number(entry.views ?? 1200);
    const views = Number.isFinite(viewsRaw) && viewsRaw >= 0 ? Math.floor(viewsRaw) : 1200;

    const yearRaw = Number(entry.year ?? 2026);
    const year = Number.isFinite(yearRaw) && yearRaw >= 1900 ? Math.floor(yearRaw) : 2026;

    const subtitle =
      typeof entry.subtitle === 'string' && entry.subtitle.trim()
        ? entry.subtitle.trim()
        : `${CATEGORY_LABELS[category]} · Nhập từ JSON`;

    const description =
      typeof entry.description === 'string' && entry.description.trim()
        ? entry.description.trim()
        : `Video hợp lệ từ danh mục cục bộ (${CATEGORY_LABELS[category]}).`;

    const director =
      typeof entry.director === 'string' && entry.director.trim()
        ? entry.director.trim()
        : typeof entry.author === 'string' && entry.author.trim()
          ? entry.author.trim()
          : 'Biên tập viên';

    items.push({
      id,
      title,
      subtitle,
      description,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      durationSec,
      views,
      year,
      resolution: normalizeResolution(entry.resolution),
      hlsTag: streamUrl?.toLowerCase().includes('.m3u8') ? 'HLS Adaptive' : streamUrl ? 'MP4 Stream' : 'VOD Preview',
      director,
      thumbnail,
      accentGradient: 'from-zinc-800 via-[#202026] to-[#161618]',
      featured: Boolean(entry.featured),
      streamUrl,
    });
  });

  return {
    items,
    skippedUnapproved,
    skippedUnsafe,
    skippedInvalid,
  };
}

export const SAMPLE_COMPLIANT_JSON_CATALOG = {
  catalog: 'KinoStream Safe Catalog Sample',
  items: [
    {
      id: 'sample-sunset-harbor',
      title: 'Hoàng Hôn Cảng Biển Miền Trung',
      subtitle: 'Tài liệu ngắn · Ghi hình 4K HDR',
      description: 'Nhịp sống ngư dân và những con tàu trở về bến cảng lúc chiều tà.',
      category: 'documentary',
      durationSec: 1240,
      views: 18500,
      year: 2026,
      resolution: '1080p',
      director: 'Minh Nhật',
      rights_status: 'approved',
      publication_status: 'published',
      distribution_rights_verified: true,
      age_verified: true,
      consent_verified: true,
      distribution_evidence_ref: 'sample:distribution-license',
      age_evidence_ref: 'sample:age-review',
      consent_evidence_ref: 'sample:consent-record',
      valid_until: '2099-12-31T23:59:59.000Z',
        verification_method: 'server_evidence_verifier',
        verification_attestation_id: 'test-attestation:approved',
      playback_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      thumbnail: null,
    },
    {
      id: 'sample-chamber-strings',
      title: 'Hòa Tấu Thính Phòng Mùa Thu',
      subtitle: 'Âm nhạc nguyên bản · Nhà hát Lớn',
      description: 'Trích đoạn biểu diễn tứ tấu đàn dây trong không gian âm học tự nhiên.',
      category: 'music',
      durationSec: 980,
      views: 9400,
      year: 2026,
      resolution: '1080p',
      director: 'Thu Hà',
      rights_status: 'approved',
      publication_status: 'published',
      distribution_rights_verified: true,
      age_verified: true,
      consent_verified: true,
      distribution_evidence_ref: 'sample:distribution-license',
      age_evidence_ref: 'sample:age-review',
      consent_evidence_ref: 'sample:consent-record',
      valid_until: '2099-12-31T23:59:59.000Z',
        verification_method: 'server_evidence_verifier',
        verification_attestation_id: 'test-attestation:approved',
      playback_url: null,
      thumbnail: null,
    },
  ],
};
