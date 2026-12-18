import {PagesContext, json, requireSession, validConfig} from "../../_lib/session";

type SourceRecord = {
  id: string;
  title: string;
  provider?: string;
  stream_url?: string | null;
  source_url?: string | null;
  stream_type?: string | null;
  created_at?: string;
  status?: string;
};

const upstreamStatus = (status: string): string => status === "pending" ? "pending_review" : status;

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;
  if (!validConfig(context.env)) return json({error: "admin_proxy_not_configured"}, 503);

  const incoming = new URL(context.request.url);
  const status = incoming.searchParams.get("status") || "pending";
  if (!["pending", "approved", "rejected", "all"].includes(status)) return json({error: "invalid_status"}, 400);

  const target = new URL("/api/admin/video-sources", context.env.AI_BOT_API_BASE);
  if (status !== "all") target.searchParams.set("status", upstreamStatus(status));

  const upstream = await fetch(target, {
    headers: {authorization: "Bearer " + context.env.ADMIN_TOKEN, accept: "application/json"},
  });
  const raw = await upstream.text();
  if (!upstream.ok) {
    return new Response(raw, {status: upstream.status, headers: {"content-type": upstream.headers.get("content-type") || "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff"}});
  }

  let payload: {items?: SourceRecord[]};
  try { payload = JSON.parse(raw) as {items?: SourceRecord[]}; }
  catch { return json({error: "invalid_upstream_response"}, 502); }
  const items = Array.isArray(payload.items) ? payload.items.map((item) => ({
    id: item.id,
    title: item.title,
    source_type: item.provider || "Nguồn video",
    external_url: item.stream_url || item.source_url || null,
    content_type: item.stream_type || null,
    created_at: item.created_at,
    moderation_status: item.status === "pending_review" ? "pending" : item.status,
  })) : [];

  return json({ok: true, items, total: items.length});
}
