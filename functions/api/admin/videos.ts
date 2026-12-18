import {PagesContext, json, requireSession, validConfig} from "../../_lib/session";

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;
  if (!validConfig(context.env)) return json({error: "admin_proxy_not_configured"}, 503);
  const incoming = new URL(context.request.url);
  const status = incoming.searchParams.get("status") || "pending";
  if (!["pending", "approved", "rejected", "all"].includes(status)) return json({error: "invalid_status"}, 400);
  const limit = Math.min(100, Math.max(1, Number.parseInt(incoming.searchParams.get("limit") || "50", 10) || 50));
  const offset = Math.max(0, Number.parseInt(incoming.searchParams.get("offset") || "0", 10) || 0);
  const target = new URL("/api/admin/videos", context.env.AI_BOT_API_BASE);
  target.searchParams.set("status", status);
  target.searchParams.set("limit", String(limit));
  target.searchParams.set("offset", String(offset));
  const upstream = await fetch(target, {headers: {authorization: "Bearer " + context.env.ADMIN_TOKEN, accept: "application/json"}});
  const body = await upstream.text();
  return new Response(body, {status: upstream.status, headers: {"content-type": upstream.headers.get("content-type") || "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff"}});
}
