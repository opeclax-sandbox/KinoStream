export interface M3uChannel {
  id: string;
  name: string;
  tvgId: string;
  tvgName: string;
  logoUrl: string | null;
  group: string;
  groupLabel: string;
  streamUrl: string;
  protocol: 'HLS' | 'TS' | 'STREAM';
  isHttps: boolean;
}

const GROUP_TRANSLATIONS: Record<string, string> = {
  '体育': 'Thể thao',
  '体育-今天': 'Thể thao · Hôm nay',
  '体育-昨天': 'Thể thao · Phát lại',
  '体育-明天': 'Thể thao · Sắp diễn ra',
  '卫视': 'Kênh vệ tinh',
  '文旅': 'Du lịch & Thiên nhiên',
  '国际': 'Tin tức quốc tế',
  '教育': 'Giáo dục',
  '少儿': 'Thiếu nhi',
  '宠物': 'Thú cưng',
  '娱乐时尚': 'Giải trí & Thời trang',
  'iPanda': 'iPanda · Gấu trúc',
  'B站': 'Bilibili Live',
  '香港': 'Hồng Kông',
  '台湾': 'Đài Loan',
  '江苏': 'Giang Tô',
  '广东': 'Quảng Đông',
  '福建': 'Phúc Kiến',
  '黑龙江': 'Hắc Long Giang',
  '南京': 'Nam Kinh',
  '南京景观': 'Cảnh quan Nam Kinh',
  '青岛景观': 'Cảnh quan Thanh Đảo',
  '宁夏': 'Ninh Hạ',
  '贵州': 'Quý Châu',
  '海南': 'Hải Nam',
  '河南': 'Hà Nam',
  '云南': 'Vân Nam',
};

export function formatM3uGroupLabel(group: string): string {
  const trimmed = group.trim();
  if (!trimmed) {
    return 'Khác';
  }
  return GROUP_TRANSLATIONS[trimmed] ?? trimmed;
}

function parseExtInfLine(line: string): {
  attrs: Record<string, string>;
  title: string;
} {
  const body = line.replace(/^#EXTINF:[^\s,]*/i, '').trim();
  const attrs: Record<string, string> = {};

  let i = 0;
  let splitIndex = -1;

  while (i < body.length) {
    const ch = body[i];
    if (ch === '"') {
      i += 1;
      while (i < body.length && body[i] !== '"') {
        i += 1;
      }
    } else if (ch === ',') {
      splitIndex = i;
      break;
    }
    i += 1;
  }

  const attrPart = splitIndex >= 0 ? body.slice(0, splitIndex) : body;
  const titlePart = splitIndex >= 0 ? body.slice(splitIndex + 1).trim() : '';

  const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null = attrRegex.exec(attrPart);
  while (match !== null) {
    attrs[match[1].toLowerCase()] = match[2].trim();
    match = attrRegex.exec(attrPart);
  }

  return {attrs, title: titlePart};
}

function hashUrl(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function detectStreamProtocol(url: string): 'HLS' | 'TS' | 'STREAM' {
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8')) {
    return 'HLS';
  }
  if (lower.endsWith('.ts') || lower.includes('.ts?')) {
    return 'TS';
  }
  return 'STREAM';
}

export function parseM3uPlaylist(rawText: string): M3uChannel[] {
  if (!rawText || !rawText.trim()) {
    return [];
  }

  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const channels: M3uChannel[] = [];
  const seenUrls = new Set<string>();
  let pendingMeta: {attrs: Record<string, string>; title: string} | null = null;

  for (const line of lines) {
    if (line.startsWith('#EXTM3U')) {
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      pendingMeta = parseExtInfLine(line);
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (!/^https?:\/\//i.test(line)) {
      pendingMeta = null;
      continue;
    }

    if (seenUrls.has(line)) {
      pendingMeta = null;
      continue;
    }
    seenUrls.add(line);

    const attrs = pendingMeta?.attrs ?? {};
    const rawName = pendingMeta?.title || attrs['tvg-name'] || attrs['tvg-id'] || 'Kênh trực tiếp';
    const cleanName = rawName.replace(/^\[[^\]]+\]\s*/, '').trim() || rawName;
    const group = attrs['group-title'] || 'Khác';
    const logoRaw = attrs['tvg-logo'] || '';
    const logoUrl = /^https?:\/\//i.test(logoRaw) ? logoRaw : null;

    channels.push({
      id: `live-${hashUrl(line)}`,
      name: cleanName,
      tvgId: attrs['tvg-id'] || cleanName,
      tvgName: attrs['tvg-name'] || cleanName,
      logoUrl,
      group,
      groupLabel: formatM3uGroupLabel(group),
      streamUrl: line,
      protocol: detectStreamProtocol(line),
      isHttps: line.toLowerCase().startsWith('https://'),
    });

    pendingMeta = null;
  }

  return channels;
}

export function extractM3uGroups(channels: M3uChannel[]): Array<{
  id: string;
  label: string;
  count: number;
}> {
  const counts = new Map<string, number>();
  for (const ch of channels) {
    counts.set(ch.group, (counts.get(ch.group) ?? 0) + 1);
  }

  return Array.from(counts.entries()).map(([group, count]) => ({
    id: group,
    label: formatM3uGroupLabel(group),
    count,
  }));
}

export function filterM3uChannels(
  channels: M3uChannel[],
  options: {
    group: string;
    query: string;
    httpsOnly?: boolean;
  }
): M3uChannel[] {
  const q = options.query.trim().toLowerCase();
  return channels.filter((ch) => {
    if (options.httpsOnly && !ch.isHttps) {
      return false;
    }
    if (options.group !== 'all' && ch.group !== options.group) {
      return false;
    }
    if (!q) {
      return true;
    }
    const haystack = `${ch.name} ${ch.tvgName} ${ch.group} ${ch.groupLabel}`.toLowerCase();
    return haystack.includes(q);
  });
}
