import {PagesContext, clearSessionCookie, json, sameOrigin} from "../../_lib/session";

export async function onRequestPost(context: PagesContext): Promise<Response> {
  if (!sameOrigin(context.request, context.env.ADMIN_ALLOWED_ORIGINS)) return json({error: "forbidden_origin"}, 403);
  return new Response(JSON.stringify({ok: true}), {
    status: 200,
    headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "set-cookie": clearSessionCookie()},
  });
}
