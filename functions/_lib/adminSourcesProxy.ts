import {json, requireSession, sameOrigin, validConfig, type PagesContext} from './session';
import {validateMediaUrl} from './mediaUrlValidation';

export async function proxyAdminSources(context: PagesContext): Promise<Response> {
  const {request, env} = context;
  const path = new URL(request.url).pathname;
  const base = '/api/admin/video-sources';
  if (path === base + '/validate') {
    if (request.method !== 'POST') return json({error: 'method_not_allowed'}, 405);
    const denied = await requireSession(context);
    if (denied) return denied;
    if (!sameOrigin(request)) return json({error: 'forbidden_origin'}, 403);
    let body: unknown;
    try { body = await request.json(); } catch { return json({error: 'invalid_json'}, 400); }
    const url = body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).url : undefined;
    const result = await validateMediaUrl(url);
    return json(result, result.valid ? 200 : 422);
  }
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

  let forwardedBody: string | undefined;
  if (method === 'POST' && path === base + '/import') {
    let payload: unknown;
    try { payload = await request.json(); } catch { return json({error: 'invalid_json'}, 400); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({error: 'invalid_payload'}, 400);
    const object = payload as Record<string, unknown>;
    if (!Array.isArray(object.records) || object.records.length === 0 || object.records.length > 100) {
      return json({error: 'invalid_records'}, 400);
    }
    const records: Record<string, unknown>[] = [];
    const failures: Array<{index: number; error: string}> = [];
    for (let index = 0; index < object.records.length; index += 1) {
      const item = object.records[index];
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        failures.push({index, error: 'invalid_record'});
        continue;
      }
      const record = item as Record<string, unknown>;
      const candidate = typeof record.stream_url === 'string' ? record.stream_url : record.source_url;
      const probe = await validateMediaUrl(candidate);
      if (!probe.valid || !probe.finalUrl) {
        failures.push({index, error: probe.error || 'invalid_media_source'});
        continue;
      }
      records.push({...record, stream_url: probe.finalUrl, source_url: probe.finalUrl});
    }
    if (failures.length) return json({error: 'media_validation_failed', failures}, 422);
    forwardedBody = JSON.stringify({...object, records});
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
      body: method === 'GET' ? undefined : forwardedBody ?? await request.text(),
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
