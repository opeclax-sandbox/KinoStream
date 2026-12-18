import {PagesContext, json, requireSession, sameOrigin, validConfig} from "../../../../_lib/session";

export async function onRequestPatch(context: PagesContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;
  if (!sameOrigin(context.request)) return json({error: "forbidden_origin"}, 403);
  if (!validConfig(context.env)) return json({error: "admin_proxy_not_configured"}, 503);
  const id = context.params?.id;
  if (!id || id.length > 256) return json({error: "invalid_id"}, 400);
  let body: {status?: unknown};
  try { body = await context.request.json() as {status?: unknown}; } catch { return json({error: "invalid_json"}, 400); }
  if (body.status !== "approved" && body.status !== "rejected") return json({error: "invalid_status"}, 400);
  const target = new URL("/api/admin/videos/" + encodeURIComponent(id) + "/status", context.env.AI_BOT_API_BASE);
  const upstream = await fetch(target, {
    method: "PATCH",
    headers: {authorization: "Bearer " + context.env.ADMIN_TOKEN, "content-type": "application/json", accept: "application/json"},
    body: JSON.stringify({status: body.status}),
  });
  const responseBody = await upstream.text();
  return new Response(responseBody, {status: upstream.status, headers: {"content-type": upstream.headers.get("content-type") || "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff"}});
}
