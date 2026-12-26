import {PagesContext, json, requireSession, sameOrigin} from "../../../_lib/session";

type StreamEnv = PagesContext["env"] & {
  STREAM_ACCOUNT_ID?: string;
  STREAM_API_TOKEN?: string;
  STREAM?: {
    createDirectUpload(params: {
      maxDurationSeconds: number;
      requireSignedURLs?: boolean;
      meta?: Record<string, string>;
    }): Promise<{id?: string; uploadURL?: string}>;
  };
};

type DirectUploadResponse = {
  success?: boolean;
  errors?: Array<{code?: number; message?: string}>;
  result?: {uid?: string; uploadURL?: string};
};

export async function onRequestPost(context: PagesContext): Promise<Response> {
  if (!sameOrigin(context.request)) return json({error: "forbidden_origin"}, 403);
  const denied = await requireSession(context);
  if (denied) return denied;

  const env = context.env as StreamEnv;
  const BASIC_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

  let body: unknown;
  try { body = await context.request.json(); }
  catch { return json({error: "invalid_json"}, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({error: "invalid_json"}, 400);

  const input = body as Record<string, unknown>;
  const filename = typeof input.filename === "string" ? input.filename.trim() : "";
  const fileSize = input.fileSize;
  const fileType = typeof input.fileType === "string" ? input.fileType : "";
  if (!filename || filename.length > 180 || /[\\/\u0000-\u001f]/.test(filename)) {
    return json({error: "invalid_filename"}, 400);
  }
  if (typeof fileSize !== "number" || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > 10 * 1024 * 1024 * 1024) {
    return json({error: "invalid_file_size", maxBytes: 10 * 1024 * 1024 * 1024}, 400);
  }
  if (fileType && !["video/mp4", "video/quicktime", "video/webm", "video/x-matroska"].includes(fileType)) {
    return json({error: "unsupported_video_type"}, 415);
  }

  if (fileSize <= BASIC_UPLOAD_MAX_BYTES && env.STREAM?.createDirectUpload) {
    try {
      const upload = await env.STREAM.createDirectUpload({
        maxDurationSeconds: 14400,
        requireSignedURLs: false,
        meta: {name: filename, source: "KinoStream admin upload"},
      });
      if (!upload.id || !upload.uploadURL) return json({error: "stream_direct_upload_unavailable"}, 502);
      return json({
        ok: true,
        uid: upload.id,
        uploadURL: upload.uploadURL,
        filename,
        fileSize,
        uploadProtocol: "basic-post",
        provider: "cloudflare_stream",
      }, 201);
    } catch {
      return json({error: "stream_binding_upload_unavailable"}, 502);
    }
  }

  if (!env.STREAM_ACCOUNT_ID || !env.STREAM_API_TOKEN) {
    return json({
      error: fileSize > BASIC_UPLOAD_MAX_BYTES ? "stream_large_upload_requires_api_token" : "stream_provider_not_configured",
      maxBasicUploadBytes: BASIC_UPLOAD_MAX_BYTES,
      message: fileSize > BASIC_UPLOAD_MAX_BYTES
        ? "Tệp trên 200 MB cần cấu hình Stream API Token có quyền Stream Write để cấp phiên TUS."
        : "Cloudflare Stream Binding chưa được kích hoạt cho Worker này.",
    }, 503);
  }

  const response = await fetch(
    "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(env.STREAM_ACCOUNT_ID) + "/stream/direct_upload",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.STREAM_API_TOKEN,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        maxDurationSeconds: 14400,
        requireSignedURLs: false,
        meta: {name: filename, source: "KinoStream admin upload"},
      }),
    },
  );

  let result: DirectUploadResponse;
  try { result = await response.json() as DirectUploadResponse; }
  catch { return json({error: "stream_provider_invalid_response"}, 502); }
  if (!response.ok || !result.success || !result.result?.uid || !result.result.uploadURL) {
    return json({error: "stream_direct_upload_unavailable"}, 502);
  }

  return json({
    ok: true,
    uid: result.result.uid,
    uploadURL: result.result.uploadURL,
    filename,
    fileSize,
    uploadProtocol: "tus",
    provider: "cloudflare_stream",
  }, 201);
}
