const MAX_REDIRECTS = 4;
const MAX_HLS_BYTES = 256 * 1024;

export type MediaProbeResult = {
  valid: boolean;
  kind?: "hls" | "mp4" | "webm";
  finalUrl?: string;
  contentType?: string;
  error?: string;
};

function isPublicHttpUrl(value: string): URL | null {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host === "0.0.0.0" || host === "::" || host === "::1" ||
      /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^fc[0-9a-f]{2}:/i.test(host) || /^fd[0-9a-f]{2}:/i.test(host) ||
      /^fe80:/i.test(host)) return null;
  return url;
}

async function readPrefix(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const part = await reader.read();
      if (part.done) break;
      const remaining = maxBytes - total;
      const chunk = part.value.slice(0, remaining);
      chunks.push(chunk);
      total += chunk.length;
      if (chunk.length < part.value.length) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

function classify(url: URL): "hls" | "mp4" | "webm" | null {
  const path = url.pathname.toLowerCase();
  if (path.endsWith(".m3u8")) return "hls";
  if (path.endsWith(".mp4")) return "mp4";
  if (path.endsWith(".webm")) return "webm";
  return null;
}

export async function validateMediaUrl(rawUrl: unknown): Promise<MediaProbeResult> {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return {valid: false, error: "URL nguồn video bị thiếu."};
  }
  let current = isPublicHttpUrl(rawUrl.trim());
  if (!current) return {valid: false, error: "URL phải là HTTP(S) công khai, không chứa thông tin đăng nhập và không trỏ tới máy chủ nội bộ."};

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const kind = classify(current);
    if (!kind) return {valid: false, error: "Chỉ chấp nhận URL kết thúc bằng .m3u8, .mp4 hoặc .webm."};
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {Range: kind === "hls" ? "bytes=0-" + (MAX_HLS_BYTES - 1) : "bytes=0-31", Accept: kind === "hls" ? "application/vnd.apple.mpegurl,application/x-mpegURL,*/*" : "video/*,application/octet-stream"},
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      return {valid: false, error: "Không thể truy cập URL nguồn video (lỗi mạng hoặc hết thời gian chờ)."};
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) return {valid: false, error: "URL chuyển hướng quá nhiều lần hoặc thiếu đích chuyển hướng."};
      let next: URL | null = null;
      try { next = isPublicHttpUrl(new URL(location, current).toString()); } catch { /* Invalid redirect target. */ }
      if (!next) return {valid: false, error: "Đích chuyển hướng không phải URL HTTP(S) công khai hợp lệ."};
      current = next;
      continue;
    }

    if (response.status !== 200 && response.status !== 206) {
      return {valid: false, error: "Nguồn video trả về HTTP " + response.status + "."};
    }

    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
      return {valid: false, error: "URL trả về trang HTML, không phải tệp video hoặc manifest."};
    }

    if (kind === "hls") {
      if (!/(mpegurl|vnd\.apple\.mpegurl|x-mpegurl)/i.test(contentType) && contentType !== "application/octet-stream" && contentType !== "text/plain") {
        return {valid: false, error: "HLS phải trả về MIME type playlist/mpegurl; nhận được " + (contentType || "không có MIME type") + "."};
      }
      const body = new TextDecoder().decode(await readPrefix(response, MAX_HLS_BYTES));
      if (!/^\uFEFF?\s*#EXTM3U(?:\r?\n|$)/.test(body)) {
        return {valid: false, error: "Nội dung URL không phải HLS manifest hợp lệ (#EXTM3U bị thiếu)."};
      }
    } else {
      const accepted = kind === "mp4"
        ? ["video/mp4", "application/mp4", "application/octet-stream"]
        : ["video/webm", "application/webm", "application/octet-stream"];
      if (!accepted.includes(contentType)) {
        return {valid: false, error: "Nguồn " + kind.toUpperCase() + " trả về MIME type không hợp lệ: " + (contentType || "không có MIME type") + "."};
      }
      const bytes = await readPrefix(response, 32);
      if (kind === "mp4") {
        const signature = new TextDecoder().decode(bytes.slice(4, 8));
        if (bytes.length < 12 || signature !== "ftyp") return {valid: false, error: "Nội dung phản hồi không có chữ ký tệp MP4 hợp lệ."};
      } else {
        const signature = Array.from(bytes.slice(0, 4)).map((v) => v.toString(16).padStart(2, "0")).join("");
        if (signature !== "1a45dfa3") return {valid: false, error: "Nội dung phản hồi không có chữ ký tệp WebM hợp lệ."};
      }
    }
    return {valid: true, kind, finalUrl: current.toString(), contentType};
  }
  return {valid: false, error: "Không thể xác minh nguồn video."};
}
