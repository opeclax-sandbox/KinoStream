export type MediaKind = 'hls' | 'mp4' | 'webm';

export type MediaProbeErrorCode =
  | 'invalid_url'
  | 'blocked_url'
  | 'invalid_redirect'
  | 'too_many_redirects'
  | 'timeout'
  | 'unreachable'
  | 'http_error'
  | 'empty_response'
  | 'html_response'
  | 'hls_manifest_invalid'
  | 'media_signature_invalid'
  | 'media_type_unsupported';

export interface MediaProbeSuccess {
  ok: true;
  kind: MediaKind;
  finalUrl: string;
  status: number;
  contentType: string;
}

export interface MediaProbeFailure {
  ok: false;
  error: MediaProbeErrorCode;
  message: string;
  finalUrl?: string;
  status?: number;
}

export type MediaProbeResult = MediaProbeSuccess | MediaProbeFailure;

export interface MediaProbeOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  expectedKind?: MediaKind;
  signal?: AbortSignal;
}

export const MAX_PROBE_URL_LENGTH = 2048;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_MAX_BYTES = 4096;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HLS_CONTENT_TYPES = new Set([
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
]);
const MP4_BOX_TYPES = new Set(['ftyp', 'styp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pdin', 'uuid']);

const ERROR_MESSAGES: Record<MediaProbeErrorCode, string> = {
  invalid_url: 'URL không đúng định dạng hoặc không dùng giao thức http/https.',
  blocked_url: 'URL trỏ tới địa chỉ nội bộ hoặc không được phép kiểm tra.',
  invalid_redirect: 'URL chuyển hướng tới đích không hợp lệ.',
  too_many_redirects: 'URL chuyển hướng quá nhiều lần; hãy dùng URL cuối cùng.',
  timeout: 'Hết thời gian kiểm tra URL media.',
  unreachable: 'Không truy cập được URL media.',
  http_error: 'URL trả về mã lỗi HTTP; không thể phát nguồn.',
  empty_response: 'URL trả về nội dung rỗng.',
  html_response: 'URL trả về trang HTML, không phải luồng video hoặc manifest HLS.',
  hls_manifest_invalid: 'Tệp .m3u8 không phải manifest HLS hợp lệ (thiếu #EXTM3U).',
  media_signature_invalid: 'Phản hồi không phải dữ liệu video MP4/WebM hợp lệ.',
  media_type_unsupported: 'URL không trả về HLS, MP4 hoặc WebM hợp lệ.',
};

function fail(error: MediaProbeErrorCode, extra: {finalUrl?: string; status?: number; message?: string} = {}): MediaProbeFailure {
  return {ok: false, error, message: extra.message ?? ERROR_MESSAGES[error], ...(extra.finalUrl ? {finalUrl: extra.finalUrl} : {}), ...(extra.status !== undefined ? {status: extra.status} : {})};
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return a >= 224;
}

function isBlockedIpv6(host: string): boolean {
  const value = host.toLowerCase();
  if (value === '::' || value === '::1') return true;
  const firstGroup = value.split(':')[0];
  if (/^f[cd][0-9a-f]{0,2}$/.test(firstGroup)) return true;
  if (/^fe[89ab][0-9a-f]?$/.test(firstGroup)) return true;
  if (/^ff[0-9a-f]{0,2}$/.test(firstGroup)) return true;
  if (value.startsWith('::ffff:')) return true;
  return false;
}

function isBlockedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) return true;
  if (host === 'metadata' || host === 'metadata.google.internal' || host === 'instance-data') return true;
  const bare = host.replace(/^\[|\]$/g, '');
  if (bare.includes(':')) return isBlockedIpv6(bare);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) return isBlockedIpv4(bare);
  // Numeric or hex-only hosts are alternate IPv4 notations.
  if (/^(\d+|0x[0-9a-f]+)$/i.test(bare)) return true;
  // Public media hosts are fully qualified; single-label names resolve on private networks.
  return !bare.includes('.');
}

function parsePublicMediaUrl(rawUrl: string): URL | 'invalid_url' | 'blocked_url' {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_PROBE_URL_LENGTH) return 'invalid_url';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'invalid_url';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'invalid_url';
  if (url.username || url.password) return 'invalid_url';
  if (isBlockedHost(url.hostname)) return 'blocked_url';
  return url;
}

function kindFromUrl(url: URL): MediaKind | null {
  const path = url.pathname.toLowerCase();
  if (path.endsWith('.m3u8')) return 'hls';
  if (path.endsWith('.mp4') || path.endsWith('.m4v')) return 'mp4';
  if (path.endsWith('.webm')) return 'webm';
  return null;
}

async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return buffer.subarray(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const {done, value} = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      const remaining = maxBytes - total;
      const piece = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(piece);
      total += piece.byteLength;
    }
  } finally {
    // Cancel the rest of the body so probing never downloads an entire video.
    await reader.cancel().catch(() => undefined);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function hasMp4Signature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false;
  const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  return MP4_BOX_TYPES.has(boxType);
}

function hasWebmSignature(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
}

function looksLikeHtml(text: string, contentType: string): boolean {
  if (contentType === 'text/html' || contentType === 'application/xhtml+xml') return true;
  const prefix = text.replace(/^\uFEFF/, '').trimStart().slice(0, 256).toLowerCase();
  if (!prefix.startsWith('<')) return false;
  return prefix.startsWith('<!--') || /^<(?:!doctype\s+html|html|head|body|script|title|meta)\b/.test(prefix) || prefix.startsWith('<!doctype html');
}

function inspectMediaResponse(input: {
  bytes: Uint8Array;
  contentType: string;
  finalUrl: string;
  status: number;
  urlKind: MediaKind | null;
  expectedKind?: MediaKind;
}): MediaProbeResult {
  const {bytes, contentType, finalUrl, status, urlKind, expectedKind} = input;
  const text = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
  const manifest = text.replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U');
  const success = (kind: MediaKind): MediaProbeSuccess => ({ok: true, kind, finalUrl, status, contentType});

  if (manifest) return success('hls');
  if (looksLikeHtml(text, contentType)) return fail('html_response', {finalUrl, status});
  if (urlKind === 'hls' || expectedKind === 'hls' || HLS_CONTENT_TYPES.has(contentType)) {
    return fail('hls_manifest_invalid', {finalUrl, status});
  }
  if (hasWebmSignature(bytes)) return success('webm');
  if (hasMp4Signature(bytes)) return success('mp4');
  if (urlKind === 'mp4' || urlKind === 'webm' || expectedKind) return fail('media_signature_invalid', {finalUrl, status});
  if (contentType.startsWith('video/') || contentType.startsWith('audio/')) return fail('media_signature_invalid', {finalUrl, status});
  return fail('media_type_unsupported', {finalUrl, status});
}

function requestFailure(error: unknown, timedOut: boolean, finalUrl: string, status?: number): MediaProbeFailure {
  if (timedOut || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))) {
    return fail('timeout', {finalUrl, status});
  }
  return fail('unreachable', {finalUrl, status});
}

export async function probeMediaUrl(rawUrl: string, options: MediaProbeOptions = {}): Promise<MediaProbeResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const parsed = parsePublicMediaUrl(rawUrl);
  if (parsed === 'invalid_url' || parsed === 'blocked_url') return fail(parsed);
  if (typeof fetchImpl !== 'function') return fail('unreachable', {finalUrl: parsed.toString()});

  let current = parsed;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('probe_timeout'));
  }, Math.max(1, timeoutMs));
  const parent = options.signal;
  const onParentAbort = () => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason);
    else parent.addEventListener('abort', onParentAbort, {once: true});
  }

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      let response: Response;
      try {
        response = await fetchImpl(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            accept: 'application/vnd.apple.mpegurl, application/x-mpegurl, video/*, */*;q=0.5',
            'user-agent': 'KinoStream-MediaProbe/1.0',
          },
          signal: controller.signal,
        });
      } catch (error) {
        return requestFailure(error, timedOut, current.toString());
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location) return fail('invalid_redirect', {finalUrl: current.toString(), status: response.status});
        if (hop === maxRedirects) return fail('too_many_redirects', {finalUrl: current.toString(), status: response.status});
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          return fail('invalid_redirect', {finalUrl: current.toString(), status: response.status});
        }
        const checked = parsePublicMediaUrl(next.toString());
        if (checked === 'invalid_url' || checked === 'blocked_url') {
          return fail('invalid_redirect', {finalUrl: current.toString(), status: response.status});
        }
        current = checked;
        continue;
      }

      const finalUrl = current.toString();
      const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (response.status < 200 || response.status >= 300) {
        await response.body?.cancel().catch(() => undefined);
        return fail('http_error', {
          finalUrl,
          status: response.status,
          message: `URL trả về mã lỗi HTTP ${response.status}; không thể phát nguồn.`,
        });
      }

      let bytes: Uint8Array;
      try {
        bytes = await readBounded(response, maxBytes);
      } catch (error) {
        return requestFailure(error, timedOut, finalUrl, response.status);
      }
      if (!bytes.byteLength) return fail('empty_response', {finalUrl, status: response.status});
      return inspectMediaResponse({
        bytes,
        contentType,
        finalUrl,
        status: response.status,
        urlKind: kindFromUrl(current),
        expectedKind: options.expectedKind,
      });
    }
    return fail('too_many_redirects', {finalUrl: current.toString()});
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
  }
}
