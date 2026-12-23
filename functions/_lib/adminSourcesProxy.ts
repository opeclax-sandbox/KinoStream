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

  try {
    const upstream = await fetch(new URL(upstreamPath, env.AI_BOT_API_BASE), {
      method,
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + env.ADMIN_TOKEN,
        accept: 'application/json',
        ...(method === 'GET' ? {} : {'content-type': 'application/json'}),
      },
      body: method === 'GET' ? undefined : await request.text(),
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
