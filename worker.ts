import type {Env} from "./functions/_lib/session";
import {onRequestGet as getSession} from "./functions/api/session";
import {onRequestPost as login} from "./functions/api/session/login";
import {onRequestPost as logout} from "./functions/api/session/logout";
import {onRequestGet as listAdminVideos} from "./functions/api/admin/videos";
import {onRequestPatch as updateAdminVideoStatus} from "./functions/api/admin/videos/[id]/status";

interface D1Result<T> { results: T[]; success: boolean }
interface D1Statement { all<T = Record<string, unknown>>(): Promise<D1Result<T>>; }
interface D1Database { prepare(query: string): D1Statement; }
type WorkerEnv = Env & { ASSETS: {fetch(request: Request): Promise<Response>}; DB: D1Database };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {status, headers: {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  }});
}
function methodNotAllowed(): Response {
  return json({error: "method_not_allowed"}, 405);
}
async function platformStatus(env: WorkerEnv): Promise<Response> {
  try {
    const rows = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('app_users','age_verifications','creator_profiles','live_rooms','live_events','memberships','wallet_accounts','wallet_ledger','payment_intents','payment_webhook_events','moderation_reports')").all<{name:string}>();
    const found = new Set(rows.results.map((row) => row.name));
    const expected = ["app_users","age_verifications","creator_profiles","live_rooms","live_events","memberships","wallet_accounts","wallet_ledger","payment_intents","payment_webhook_events","moderation_reports"];
    return json({
      database: found.size === expected.length ? "ready" : "schema_incomplete",
      tablesReady: found.size,
      tablesExpected: expected.length,
      capabilities: {
        ageVerification: "provider_not_configured",
        creatorVerification: "manual_review_required",
        liveStreaming: "stream_provider_not_configured",
        liveChatAndReactions: "identity_and_realtime_service_required",
        gifts: "disabled",
        payments: "disabled",
        coinIssuance: "disabled",
        memberships: "not_activated",
        userAuthentication: "admin_session_only",
      },
    }, found.size === expected.length ? 200 : 503);
  } catch {
    return json({database: "unavailable", error: "database_not_ready"}, 503);
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const context = {request, env};

    if (url.pathname === "/api/session") return request.method === "GET" ? getSession(context) : methodNotAllowed();
    if (url.pathname === "/api/session/login") return request.method === "POST" ? login(context) : methodNotAllowed();
    if (url.pathname === "/api/session/logout") return request.method === "POST" ? logout(context) : methodNotAllowed();
    if (url.pathname === "/api/admin/videos") return request.method === "GET" ? listAdminVideos(context) : methodNotAllowed();

    const statusMatch = url.pathname.match(/^\/api\/admin\/videos\/([^/]+)\/status$/);
    if (statusMatch) {
      if (request.method !== "PATCH") return methodNotAllowed();
      let id: string;
      try { id = decodeURIComponent(statusMatch[1]); }
      catch { return json({error: "invalid_id"}, 400); }
      return updateAdminVideoStatus({...context, params: {id}});
    }

    if (url.pathname === "/api/platform/status") return request.method === "GET" ? platformStatus(env) : methodNotAllowed();

    if (url.pathname === "/api/public/creators") {
      if (request.method !== "GET") return methodNotAllowed();
      try {
        const result = await env.DB.prepare("SELECT id, handle, display_name, bio, avatar_url, verified_at FROM creator_profiles WHERE verification_status = 'verified' ORDER BY verified_at DESC LIMIT 50").all();
        return json({items: result.results});
      } catch { return json({error: "database_not_ready"}, 503); }
    }

    if (url.pathname === "/api/public/live-rooms") {
      if (request.method !== "GET") return methodNotAllowed();
      try {
        const result = await env.DB.prepare("SELECT r.id, r.title, r.description, r.aspect_ratio, r.started_at, c.handle AS creator_handle, c.display_name AS creator_name FROM live_rooms r JOIN creator_profiles c ON c.id = r.creator_id WHERE r.status = 'live' AND c.verification_status = 'verified' ORDER BY r.started_at DESC LIMIT 50").all();
        return json({items: result.results});
      } catch { return json({error: "database_not_ready"}, 503); }
    }

    if (url.pathname === "/api/age-verification/start") {
      return request.method === "POST"
        ? json({error: "age_verification_provider_not_configured", message: "Self-declaration is not accepted as age verification. Access remains restricted until an approved provider is configured."}, 503)
        : methodNotAllowed();
    }

    if (url.pathname.startsWith("/api/payments/") || url.pathname === "/api/wallet/checkout") {
      return request.method === "POST"
        ? json({error: "payments_disabled", message: "Checkout, coin issuance and membership activation are disabled in this Preview."}, 503)
        : methodNotAllowed();
    }

    if (url.pathname.startsWith("/api/")) return json({error: "not_found"}, 404);
    return env.ASSETS.fetch(request);
  },
};
