import {Env, PagesContext, issueSession, json, sameOrigin, sessionCookie, validConfig} from "../../_lib/session";

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const {request, env} = context;
  if (!sameOrigin(request, env.ADMIN_ALLOWED_ORIGINS)) return json({error: "forbidden_origin"}, 403);
  if (!validConfig(env)) return json({error: "admin_auth_not_configured"}, 503);
  let body: {password?: unknown};
  try { body = await request.json() as {password?: unknown}; } catch { return json({error: "invalid_json"}, 400); }
  if (typeof body.password !== "string" || body.password.length < 1 || body.password.length > 1024) {
    return json({error: "invalid_credentials"}, 401);
  }
  const expected = new TextEncoder().encode(env.KINOSTREAM_ADMIN_PASSWORD);
  const supplied = new TextEncoder().encode(body.password);
  let diff = expected.length ^ supplied.length;
  const max = Math.max(expected.length, supplied.length);
  for (let i = 0; i < max; i++) diff |= (expected[i] || 0) ^ (supplied[i] || 0);
  if (diff !== 0) return json({error: "invalid_credentials"}, 401);
  const token = await issueSession(env);
  return new Response(JSON.stringify({ok: true}), {
    status: 200,
    headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "set-cookie": sessionCookie(token), "x-content-type-options": "nosniff"},
  });
}
