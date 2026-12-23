import {MAX_PROBE_URL_LENGTH, probeMediaUrl} from './mediaProbe';
import {json, requireSession, sameOrigin, validConfig, type PagesContext} from './session';

const MAX_IMPORT_BODY_BYTES = 512 * 1024;
const MAX_PROBED_RECORDS = 20;
const PROBE_CONCURRENCY = 4;

const MINOR_SIGNAL = /\\b(minor|underage|child|children|teen|teenager|adolescent)\\b|trẻ\\s*em|thiếu\\s*niên|vị\\s*thành\\s*niên|chưa\\s*đủ\\s*tuổi/i;
const SEXUAL_SIGNAL = /\\b(sexual|sex|nude|nudity|porn|erotic|explicit|exploitation|abuse)\\b|khiêu\\s*dâm|tình\\s*dục|khỏa\\s*thân|gợi\\s*dục|xâm\\s*hại|bóc\\s*lột/i;

function hasChildSafetySignal(record: Record<string, unknown>): boolean {
  const classification = String(record.moderation_status ?? record.safety_classification ?? '').toUpperCase();
  if (classification === 'BLOCKED_18+' || classification === 'CHILD_SEXUAL_EXPLOITATION') return true;
  if (record.minor_involved === true && (record.sexual_content === true || record.explicit_content === true)) return true;
  const metadata = record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
    ? record.metadata as Record<string, unknown> : {};
  if (metadata.minor_involved === true && (metadata.sexual_content === true || metadata.explicit_content === true)) return true;
  const text = [record.title, record.name, record.subtitle, record.description, record.tags,
    metadata.title, metadata.description, metadata.tags]
    .map((value) => Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : '')
    .join(' ');
  return MINOR_SIGNAL.test(text) && SEXUAL_SIGNAL.test(text);
}

type ImportRecord = {
  external_id?: unknown;
  stream_url?: unknown;
  source_url?: unknown;
  manifest_url?: unknown;
};

type EvidenceReferences = {
  distribution_evidence_ref: string;
  age_evidence_ref: string;
  consent_evidence_ref: string;
};

type EvidenceAttestation = {
  attestation_id: string;
  expires_at: string;
};

async function verifyEvidence(
  env: PagesContext['env'],
  sourceId: string,
  references: EvidenceReferences,
): Promise<{attestation?: EvidenceAttestation; response?: Response}> {
  const verifierUrl = (env as PagesContext['env'] & {EVIDENCE_VERIFIER_URL?: string}).EVIDENCE_VERIFIER_URL;
  const verifierToken = (env as PagesContext['env'] & {EVIDENCE_VERIFIER_TOKEN?: string}).EVIDENCE_VERIFIER_TOKEN;
  let parsedVerifierUrl: URL | null = null;
  try { if (verifierUrl) parsedVerifierUrl = new URL(verifierUrl); } catch { /* invalid verifier URL */ }
  if (!parsedVerifierUrl || parsedVerifierUrl.protocol !== 'https:' || !verifierToken) {
    return {response: json({
      error: 'evidence_verifier_not_configured',
      message: 'Chưa cấu hình dịch vụ xác minh bằng chứng phía máy chủ. Bản ghi tiếp tục ở trạng thái chờ duyệt.',
    }, 503)};
  }
  try {
    const upstream = await fetch(verifierUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + verifierToken,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({source_id: sourceId, evidence: references}),
    });
    if (!upstream.ok) {
      return {response: json({error: 'evidence_verification_failed', message: 'Dịch vụ xác minh chưa chấp thuận bằng chứng.'}, 422)};
    }
    const result: unknown = await upstream.json();
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      return {response: json({error: 'invalid_evidence_verifier_response'}, 502)};
    }
    const value = result as Record<string, unknown>;
    const checks = value.checks && typeof value.checks === 'object' && !Array.isArray(value.checks)
      ? value.checks as Record<string, unknown> : {};
    const expiresAt = typeof value.expires_at === 'string' ? Date.parse(value.expires_at) : NaN;
    if (
      value.verified !== true ||
      typeof value.attestation_id !== 'string' || !value.attestation_id.trim() ||
      !Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
      checks.distribution_rights !== 'verified' ||
      checks.age !== 'verified' ||
      checks.consent !== 'verified'
    ) {
      return {response: json({error: 'evidence_not_verified', message: 'Bằng chứng chưa vượt qua đầy đủ các bước xác minh quyền phân phối, độ tuổi và đồng ý.'}, 422)};
    }
    return {attestation: {attestation_id: value.attestation_id, expires_at: new Date(expiresAt).toISOString()}};
  } catch {
    return {response: json({error: 'evidence_verifier_unavailable'}, 503)};
  }
}

type InvalidRecordDetail = {
  index: number;
  external_id?: string;
  stream_url: string;
  error: string;
  message: string;
  final_url?: string;
  status?: number;
};

function recordUrl(record: ImportRecord): string | null {
  for (const value of [record.stream_url, record.source_url, record.manifest_url]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

async function probeImportRecords(records: Array<{index: number; externalId?: string; url: string}>): Promise<InvalidRecordDetail[]> {
  const details: InvalidRecordDetail[] = [];
  let cursor = 0;
  const workers = Array.from({length: Math.min(PROBE_CONCURRENCY, records.length)}, async () => {
    while (cursor < records.length) {
      const entry = records[cursor];
      cursor += 1;
      const result = await probeMediaUrl(entry.url);
      if (!result.ok) {
        details.push({
          index: entry.index,
          ...(entry.externalId ? {external_id: entry.externalId} : {}),
          stream_url: entry.url,
          error: result.error,
          message: result.message,
          ...(result.finalUrl ? {final_url: result.finalUrl} : {}),
          ...(result.status !== undefined ? {status: result.status} : {}),
        });
      }
    }
  });
  await Promise.all(workers);
  return details.sort((left, right) => left.index - right.index);
}

async function validateImportPayload(bodyText: string): Promise<Response | null> {
  let payload: unknown;
  try { payload = JSON.parse(bodyText); }
  catch { return null; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const {provider, records} = payload as {provider?: unknown; records?: unknown};
  if (!Array.isArray(records) || records.length === 0) return null;
  if (records.some((record) => record && typeof record === 'object' && !Array.isArray(record) &&
    hasChildSafetySignal(record as Record<string, unknown>))) {
    return json({
      error: 'child_safety_blocked',
      moderation_status: 'BLOCKED_18+',
      urgent_human_review_required: true,
      message: 'Nguồn bị giữ lại do tín hiệu an toàn trẻ em. Không nhập hoặc xuất bản; cần xử lý kiểm duyệt khẩn cấp theo quy trình có thẩm quyền.',
    }, 422);
  }
  if (provider === 'cloudflare_stream') {
    const attemptsToPublish = records.some((record) => {
      if (!record || typeof record !== 'object' || Array.isArray(record)) return true;
      const item = record as Record<string, unknown>;
      return item.status === 'approved' || item.publication_status === 'published' ||
        (item.metadata && typeof item.metadata === 'object' &&
          (item.metadata as Record<string, unknown>).publication_status === 'published');
    });
    if (attemptsToPublish) {
      return json({
        error: 'evidence_verification_required',
        message: 'Upload đã xử lý xong nhưng vẫn phải chờ kiểm duyệt quyền phân phối, độ tuổi và sự đồng ý. Không thể tự động xuất bản chỉ dựa trên trạng thái Cloudflare Stream.',
      }, 409);
    }
    return null;
  }

  const candidates: Array<{index: number; externalId?: string; url: string}> = [];
  records.slice(0, MAX_PROBED_RECORDS).forEach((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return;
    const typed = record as ImportRecord;
    const url = recordUrl(typed);
    if (!url) return;
    candidates.push({
      index,
      ...(typeof typed.external_id === 'string' && typed.external_id ? {externalId: typed.external_id} : {}),
      url,
    });
  });
  if (candidates.length === 0) return null;

  const details = await probeImportRecords(candidates);
  if (details.length === 0) return null;
  const first = details[0];
  const label = first.external_id ? `Nguồn "${first.external_id}"` : `Nguồn #${first.index + 1}`;
  return json({
    error: 'invalid_stream_url',
    message: `${label} bị từ chối: ${first.message} Không có nguồn nào được nhập; hãy sửa hoặc thay URL.`,
    details,
  }, 422);
}

export async function validateAdminSourceUrl(context: PagesContext): Promise<Response> {
  const {request} = context;
  if (request.method !== 'POST') return json({error: 'method_not_allowed'}, 405);
  const denied = await requireSession(context);
  if (denied) return denied;
  if (!sameOrigin(request)) return json({error: 'forbidden_origin'}, 403);

  const raw = await request.text();
  if (raw.length > 8 * 1024) return json({error: 'payload_too_large'}, 413);
  let body: unknown;
  try { body = JSON.parse(raw); }
  catch { return json({error: 'invalid_json'}, 400); }
  const url = body && typeof body === 'object' && !Array.isArray(body) ? (body as {url?: unknown}).url : undefined;
  if (typeof url !== 'string' || !url.trim() || url.length > MAX_PROBE_URL_LENGTH) return json({error: 'invalid_url'}, 400);

  const result = await probeMediaUrl(url);
  if (result.ok) {
    return json({
      valid: true,
      kind: result.kind,
      finalUrl: result.finalUrl,
      status: result.status,
      contentType: result.contentType,
    });
  }
  return json({
    valid: false,
    error: result.error,
    message: result.message,
    ...(result.finalUrl ? {finalUrl: result.finalUrl} : {}),
    ...(result.status !== undefined ? {status: result.status} : {}),
  });
}

export async function proxyAdminSources(context: PagesContext): Promise<Response> {
  const {request, env} = context;
  const path = new URL(request.url).pathname;
  const base = '/api/admin/video-sources';
  const recordAction = path.match(/^\/api\/admin\/video-sources\/([^/]+)\/(rights|review)$/);
  let upstreamPath: string;
  let method: string;
  if (path === base) {
    upstreamPath = base;
    method = 'GET';
  } else if (path === base + '/import') {
    upstreamPath = path;
    method = 'POST';
  } else if (recordAction) {
    let id: string;
    try { id = decodeURIComponent(recordAction[1]); }
    catch { return json({error: 'invalid_id'}, 400); }
    if (!id || id.length > 256 || /[/\\]/.test(id) || id === '.' || id === '..') {
      return json({error: 'invalid_id'}, 400);
    }
    upstreamPath = base + '/' + encodeURIComponent(id) + '/' + recordAction[2];
    method = 'PATCH';
  } else {
    return json({error: 'not_found'}, 404);
  }
  if (request.method !== method) return json({error: 'method_not_allowed'}, 405);
  const denied = await requireSession(context);
  if (denied) return denied;
  if (method !== 'GET' && !sameOrigin(request)) return json({error: 'forbidden_origin'}, 403);
  if (!validConfig(env)) return json({error: 'admin_proxy_not_configured'}, 503);

  let bodyText: string | undefined;
  if (method !== 'GET') {
    bodyText = await request.text();
    if (bodyText.length > MAX_IMPORT_BODY_BYTES) return json({error: 'payload_too_large'}, 413);
    if (path === base + '/import') {
      const rejection = await validateImportPayload(bodyText);
      if (rejection) return rejection;
    }
    if (recordAction && (recordAction[2] === 'rights' || recordAction[2] === 'review')) {
      let payload: unknown;
      try { payload = JSON.parse(bodyText); } catch { return json({error: 'invalid_json'}, 400); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({error: 'invalid_payload'}, 400);
      const item = payload as Record<string, unknown>;
      if (recordAction[2] === 'review' && item.action !== 'approve') {
        // Reject/restrict actions do not require evidence approval.
      } else {
        const references: EvidenceReferences = {
          distribution_evidence_ref: typeof item.distribution_evidence_ref === 'string' ? item.distribution_evidence_ref.trim() : '',
          age_evidence_ref: typeof item.age_evidence_ref === 'string' ? item.age_evidence_ref.trim() : '',
          consent_evidence_ref: typeof item.consent_evidence_ref === 'string' ? item.consent_evidence_ref.trim() : '',
        };
        if (Object.values(references).some((value) => !value || value.length > 2048)) {
          return json({error: 'evidence_references_required'}, 400);
        }
        let sourceId: string;
        try { sourceId = decodeURIComponent(recordAction[1]); } catch { return json({error: 'invalid_id'}, 400); }
        const verified = await verifyEvidence(env, sourceId, references);
        if (verified.response) return verified.response;
        const attestation = verified.attestation!;
        const normalized = {
          ...item,
          ...references,
          distribution_rights_verified: true,
          age_verified: true,
          consent_verified: true,
          valid_until: attestation.expires_at,
          verification_attestation_id: attestation.attestation_id,
          verification_method: 'server_evidence_verifier',
        };
        bodyText = JSON.stringify(recordAction[2] === 'rights'
          ? normalized
          : {...normalized, action: 'approve'});
      }
    }
  }

  try {
    const upstream = await fetch(new URL(upstreamPath, env.AI_BOT_API_BASE), {
      method,
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + env.ADMIN_TOKEN,
        accept: 'application/json',
        ...(method === 'GET' ? {} : {'content-type': 'application/json'}),
      },
      body: bodyText,
    });
    // Keep authentication failure at the upstream distinct from a missing local session.
    if (upstream.status === 401) return json({error: 'admin_upstream_unauthorized'}, 502);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'},
    });
  } catch {
    return json({error: 'admin_upstream_unavailable'}, 502);
  }
}
