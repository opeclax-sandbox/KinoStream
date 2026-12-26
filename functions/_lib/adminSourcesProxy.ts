import {MAX_PROBE_URL_LENGTH, probeMediaUrl} from './mediaProbe';
import {json, requireSession, sameOrigin, validConfig, type PagesContext} from './session';

const MAX_IMPORT_BODY_BYTES = 512 * 1024;
const MAX_PROBED_RECORDS = 20;
const PROBE_CONCURRENCY = 4;

function isSafeHttps(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

const MINOR_SIGNAL = /\b(minor|underage|child|children|teen|teenager|adolescent)\b|trẻ\s*em|thiếu\s*niên|vị\s*thành\s*niên|chưa\s*đủ\s*tuổi/i;
const SEXUAL_SIGNAL = /\b(sexual|sex|nude|nudity|porn|erotic|explicit|exploitation|abuse)\b|khiêu\s*dâm|tình\s*dục|khỏa\s*thân|gợi\s*dục|xâm\s*hại|bóc\s*lột/i;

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
  const verifierUrl = env.EVIDENCE_VERIFIER_URL;
  const verifierToken = env.EVIDENCE_VERIFIER_TOKEN;
  let parsedVerifierUrl: URL | null = null;
  try { if (verifierUrl) parsedVerifierUrl = new URL(verifierUrl); } catch { /* invalid verifier URL */ }
  if (!parsedVerifierUrl || parsedVerifierUrl.protocol !== 'https:' || !verifierToken) {
    return {response: json({
      error: 'evidence_verifier_not_configured',
      message: 'Chưa cấu hình dịch vụ xác minh bằng chứng phía máy chủ. Bản ghi tiếp tục ở trạng thái chờ duyệt.',
    }, 503)};
  }
  try {
    const upstream = await fetch(parsedVerifierUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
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
        error: 'manual_review_required',
        message: 'Upload đã xử lý xong nhưng vẫn phải chờ Admin kiểm tra quyền phân phối, độ tuổi, sự đồng ý và an toàn nội dung. Không thể tự động xuất bản chỉ dựa trên trạng thái Cloudflare Stream.',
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


function isSafePublicPosterTarget(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
        host.endsWith('.internal') || host === 'metadata.google.internal' || host.includes(':')) return null;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
    if (!host.includes('.') || host.length > 253) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

export async function proxyAdminPoster(context: PagesContext): Promise<Response> {
  const {request} = context;
  if (request.method !== 'GET') return json({error: 'method_not_allowed'}, 405);
  const denied = await requireSession(context);
  if (denied) return denied;
  const raw = new URL(request.url).searchParams.get('url') || '';
  if (!raw || raw.length > 2048) return json({error: 'invalid_poster_url'}, 400);
  let target = isSafePublicPosterTarget(raw);
  if (!target) return json({error: 'unsafe_poster_url'}, 400);
  try {
    let upstream: Response | null = null;
    for (let hop = 0; hop <= 3; hop += 1) {
      upstream = await fetch(target.toString(), {
        method: 'GET', redirect: 'manual',
        headers: {accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*;q=0.9,*/*;q=0.1'},
      });
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
      const location = upstream.headers.get('location');
      if (!location || hop === 3) return json({error: 'poster_redirect_rejected'}, 502);
      const next = isSafePublicPosterTarget(new URL(location, target).toString());
      if (!next) return json({error: 'unsafe_poster_redirect'}, 502);
      target = next;
    }
    if (!upstream || !upstream.ok) return json({error: 'poster_upstream_unavailable'}, 502);
    const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return json({error: 'poster_response_not_image'}, 415);
    const maxBytes = 8 * 1024 * 1024;
    if (Number(upstream.headers.get('content-length') || 0) > maxBytes) return json({error: 'poster_too_large'}, 413);
    if (!upstream.body) return json({error: 'poster_empty'}, 502);
    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) { await reader.cancel(); return json({error: 'poster_too_large'}, 413); }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new Response(bytes, {status: 200, headers: {
      'content-type': contentType, 'content-length': String(total),
      'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    }});
  } catch { return json({error: 'poster_fetch_failed'}, 502); }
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
  const auditPath = path === base + '/audit';
  const recordAction = path.match(/^\/api\/admin\/video-sources\/([^/]+)\/(rights|review)$/);
  const bulkReview = path === base + '/review-bulk';
  const sourceUpdate = request.method === 'PATCH' && path !== base + '/import' && !auditPath
    ? path.match(/^\/api\/admin\/video-sources\/([^/]+)$/) : null;
  let upstreamPath: string;
  let method: string;
  if (auditPath) {
    upstreamPath = '';
    method = 'GET';
  } else if (path === base) {
    upstreamPath = base + new URL(request.url).search;
    method = 'GET';
  } else if (path === base + '/import' || bulkReview) {
    upstreamPath = path;
    method = 'POST';
  } else if (recordAction || sourceUpdate) {
    let id: string;
    try { id = decodeURIComponent((recordAction || sourceUpdate)![1]); }
    catch { return json({error: 'invalid_id'}, 400); }
    if (!id || id.length > 256 || /[/\\\\]/.test(id) || id === '.' || id === '..') {
      return json({error: 'invalid_id'}, 400);
    }
    upstreamPath = base + '/' + encodeURIComponent(id) + (recordAction ? '/' + recordAction[2] : '');
    method = 'PATCH';
  } else {
    return json({error: 'not_found'}, 404);
  }
  if (request.method !== method) return json({error: 'method_not_allowed'}, 405);
  const denied = await requireSession(context);
  if (denied) return denied;
  if (method !== 'GET' && !sameOrigin(request)) return json({error: 'forbidden_origin'}, 403);

  if (auditPath) {
    if (!env.DB) return json({error: 'admin_audit_not_configured'}, 503);
    try {
      const result = await env.DB.prepare(
        'SELECT id, source_id, action, reviewer_id, reason, attestation_json, outcome, upstream_status, created_at, completed_at FROM admin_review_audit ORDER BY created_at DESC LIMIT 100',
      ).all<Record<string, unknown>>();
      return json({items: result.results});
    } catch {
      return json({error: 'admin_audit_unavailable'}, 503);
    }
  }

  if (!validConfig(env)) return json({error: 'admin_proxy_not_configured'}, 503);

  let bodyText: string | undefined;
  let auditId: string | null = null;
  const auditIds: string[] = [];
  if (method !== 'GET') {
    bodyText = await request.text();
    if (bodyText.length > MAX_IMPORT_BODY_BYTES) return json({error: 'payload_too_large'}, 413);
    if (path === base + '/import') {
      const rejection = await validateImportPayload(bodyText);
      if (rejection) return rejection;
    }
    if (bulkReview) {
      let payload: unknown;
      try { payload = JSON.parse(bodyText); } catch { return json({error: 'invalid_json'}, 400); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({error: 'invalid_payload'}, 400);
      const item = payload as Record<string, unknown>;
      const action = item.action === 'approve' || item.action === 'reject' ? item.action : '';
      const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
      const ids = Array.isArray(item.source_ids) ? [...new Set(item.source_ids.filter((value): value is string => typeof value === 'string' && value.length > 0))] : [];
      if (!action || !reason || reason.length > 2000 || !ids.length || ids.length > 50) {
        return json({error: 'bulk_review_requires_action_reason_and_1_to_50_source_ids'}, 400);
      }
      if (!env.DB) return json({error: 'admin_audit_not_configured'}, 503);
      const auditDb = env.DB;
      try {
        for (const sourceId of ids) {
          const id = crypto.randomUUID();
          auditIds.push(id);
          const inserted = await auditDb.prepare(
            'INSERT INTO admin_review_audit (id, source_id, action, reviewer_id, reason, attestation_json, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ).bind(id, sourceId, action, 'kinostream-admin', reason, JSON.stringify({review_mode: 'bulk', source_count: ids.length}), 'pending').run();
          if (!inserted.success) return json({error: 'admin_audit_write_failed'}, 503);
        }
      } catch {
        return json({error: 'admin_audit_write_failed'}, 503);
      }
    }
    if (recordAction || sourceUpdate) {
      let payload: unknown;
      try { payload = JSON.parse(bodyText); } catch { return json({error: 'invalid_json'}, 400); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({error: 'invalid_payload'}, 400);
      const item = payload as Record<string, unknown>;
      const action = sourceUpdate
        ? (item.safety_status !== undefined ? 'safety_review' : item.thumbnail_url !== undefined ? 'poster_update' : 'media_update')
        : recordAction![2] === 'rights' ? 'rights' : String(item.action || 'review');
      const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
      if (!reason || reason.length > 2000) return json({error: 'invalid_review_reason'}, 400);

      if (sourceUpdate) {
        const hasPoster = item.thumbnail_url !== undefined;
        const hasPlayback = item.stream_url !== undefined || item.playback_url !== undefined;
        const hasSafety = item.safety_status !== undefined;
        if (!hasPoster && !hasPlayback && !hasSafety) return json({error: 'media_or_safety_update_required'}, 400);
        if (hasPoster && !isSafeHttps(item.thumbnail_url)) return json({error: 'valid_https_thumbnail_required'}, 400);
        const playbackValue = item.playback_url !== undefined ? item.playback_url : item.stream_url;
        if (hasPlayback && !isSafeHttps(playbackValue)) {
          return json({error: 'valid_https_stream_url_required'}, 400);
        }
        if (typeof playbackValue === 'string' && /\/live-bvc\/|\/live\//i.test(playbackValue)) {
          return json({error: 'vod_stream_url_required'}, 400);
        }
        if (hasPlayback) {
          item.playback_url = playbackValue;
          item.stream_url = playbackValue;
        }
        if (hasSafety) {
          const safetyStatus = String(item.safety_status || '').toUpperCase();
          const safetyNotes = typeof item.safety_review_notes === 'string' ? item.safety_review_notes.trim() : '';
          if (!['SAFE', 'REVIEW_REQUIRED', 'BLOCKED'].includes(safetyStatus)) {
            return json({error: 'invalid_safety_status'}, 400);
          }
          if (safetyStatus === 'SAFE' && safetyNotes.length < 12) {
            return json({error: 'safety_review_notes_required'}, 400);
          }
          item.safety_status = safetyStatus;
          item.safety_review_notes = safetyNotes;
        }
        bodyText = JSON.stringify(item);
      } else if (recordAction && recordAction[2] === 'review' && item.action === 'approve') {
        return json({
          error: 'bulk_approval_required',
          message: 'Duyệt video chỉ thực hiện qua nút duyệt cả lô. Backend sẽ tự kiểm tra bằng chứng và điều kiện xuất bản.',
        }, 400);
      } else if (recordAction && recordAction[2] === 'rights') {
        const references: EvidenceReferences = {
          distribution_evidence_ref: typeof item.distribution_evidence_ref === 'string' ? item.distribution_evidence_ref.trim() : '',
          age_evidence_ref: typeof item.age_evidence_ref === 'string' ? item.age_evidence_ref.trim() : '',
          consent_evidence_ref: typeof item.consent_evidence_ref === 'string' ? item.consent_evidence_ref.trim() : '',
        };
        const rightsHolder = typeof item.rights_holder === 'string' ? item.rights_holder.trim() : '';
        const licenseReference = typeof item.license_reference === 'string' ? item.license_reference.trim() : '';
        if (!rightsHolder || rightsHolder.length > 300 || !licenseReference || licenseReference.length > 300) {
          return json({error: 'rights_holder_and_license_reference_required', message: 'Cần ghi rõ chủ thể nắm giữ quyền và mã/số giấy phép hoặc hợp đồng.'}, 400);
        }
        if (!references.distribution_evidence_ref || !references.age_evidence_ref || !references.consent_evidence_ref) {
          return json({error: 'complete_rights_evidence_required'}, 400);
        }
        if (![references.distribution_evidence_ref, references.age_evidence_ref, references.consent_evidence_ref].every(isSafeHttps)) {
          return json({error: 'complete_https_rights_evidence_required'}, 400);
        }
        let sourceId: string;
        try { sourceId = decodeURIComponent(recordAction[1]); }
        catch { return json({error: 'invalid_id'}, 400); }
        if (item.verification_mode === 'manual_admin_attestation') {
          const supplied = item.manual_attestation && typeof item.manual_attestation === 'object' && !Array.isArray(item.manual_attestation)
            ? item.manual_attestation as Record<string, unknown> : {};
          const requiredChecks = ['distribution_rights', 'adult_age', 'informed_consent', 'content_safety'];
          const safetyNotes = typeof item.safety_review_notes === 'string' ? item.safety_review_notes.trim() : '';
          if (requiredChecks.some((key) => supplied[key] !== true) || safetyNotes.length < 12) {
            return json({
              error: 'complete_manual_attestation_required',
              message: 'Cần xác nhận đủ quyền phân phối, người trưởng thành, sự đồng ý, an toàn nội dung và ghi chú kiểm duyệt trước khi lập biên bản.',
            }, 400);
          }
          auditId = crypto.randomUUID();
          const reviewedAt = new Date().toISOString();
          const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
          const attestation = {
            distribution_rights: true, adult_age: true, informed_consent: true, content_safety: true,
            method: 'manual_admin_attestation', reviewer_id: 'kinostream-admin',
            reviewed_at: reviewedAt, audit_id: auditId,
          };
          Object.assign(item, {
            ...references,
            rights_evidence_url: references.distribution_evidence_ref,
            rights_holder: rightsHolder,
            license_reference: licenseReference,
            rights_status: 'verified',
            distribution_rights_verified: true,
            age_verified: true,
            consent_verified: true,
            safety_status: 'ADMIN_REVIEWED_SAFE',
            safety_review_notes: safetyNotes,
            verification_method: 'manual_admin_attestation',
            verification_attestation_id: auditId,
            valid_until: expiresAt,
            manual_attestation: attestation,
            evidence_notes: 'Manual admin attestation recorded in audit ' + auditId,
          });
          bodyText = JSON.stringify(item);
        } else {
          const verification = await verifyEvidence(env, sourceId, references);
          if (!verification.attestation) {
            return verification.response || json({error: 'evidence_verification_failed'}, 422);
          }
          Object.assign(item, {
            ...references,
            rights_evidence_url: references.distribution_evidence_ref,
            rights_holder: rightsHolder,
            license_reference: licenseReference,
            distribution_rights_verified: true,
            age_verified: true,
            consent_verified: true,
            valid_until: verification.attestation.expires_at,
            evidence_notes: 'Server evidence verifier attestation: ' + verification.attestation.attestation_id,
          });
          bodyText = JSON.stringify(item);
        }
      }

      if (!env.DB) return json({error: 'admin_audit_not_configured'}, 503);
      if (!auditId) auditId = crypto.randomUUID();
      try {
        const inserted = await env.DB.prepare(
          'INSERT INTO admin_review_audit (id, source_id, action, reviewer_id, reason, attestation_json, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).bind(
          auditId,
          decodeURIComponent((recordAction || sourceUpdate)![1]),
          action,
          'kinostream-admin',
          reason,
          JSON.stringify(sourceUpdate
            ? {changed_fields: [
                ...(typeof item.thumbnail_url === 'string' ? ['thumbnail_url'] : []),
                ...(typeof item.playback_url === 'string' ? ['playback_url', 'stream_url'] : typeof item.stream_url === 'string' ? ['stream_url'] : []),
                ...(typeof item.safety_status === 'string' ? ['safety_status', 'safety_review_notes'] : []),
              ]}
            : recordAction?.[2] === 'rights'
              ? {
                  verification_method: (item as Record<string, unknown>).verification_mode === 'manual_admin_attestation' ? 'manual_admin_attestation' : 'server_evidence_verifier',
                  evidence_refs_present: true,
                  ...(auditId ? {attestation_id: auditId, manual_checks: (item as Record<string, any>).manual_attestation} : {}),
                }
              : {review_action: action}),
          'pending',
        ).run();
        if (!inserted.success) return json({error: 'admin_audit_write_failed'}, 503);
        auditIds.push(auditId);
      } catch {
        return json({error: 'admin_audit_write_failed'}, 503);
      }
    }
  }

  const finishAudit = async (outcome: 'succeeded' | 'failed', status: number) => {
    const ids = auditIds.length ? auditIds : auditId ? [auditId] : [];
    if (!ids.length || !env.DB) return;
    try {
      for (const id of ids) {
        await env.DB.prepare(
          'UPDATE admin_review_audit SET outcome = ?, upstream_status = ?, completed_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE id = ?',
        ).bind(outcome, status, id).run();
      }
    } catch {
      // Pending audit rows remain visible if completion recording fails.
    }
  };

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
    await finishAudit(upstream.ok ? 'succeeded' : 'failed', upstream.status);
    if (upstream.status === 401) return json({error: 'admin_upstream_unauthorized'}, 502);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'},
    });
  } catch {
    await finishAudit('failed', 502);
    return json({error: 'admin_upstream_unavailable'}, 502);
  }
}
