import type {Env} from "./functions/_lib/session";
import {
  onRequestGet as getSession,
} from "./functions/api/session";
import {
  onRequestPost as login,
} from "./functions/api/session/login";
import {
  onRequestPost as logout,
} from "./functions/api/session/logout";
import {
  onRequestGet as listAdminVideos,
} from "./functions/api/admin/videos";
import {
  onRequestPatch as updateAdminVideoStatus,
} from "./functions/api/admin/videos/[id]/status";

type WorkerEnv = Env & {
  ASSETS: {fetch(request: Request): Promise<Response>};
};

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({error: "method_not_allowed"}), {
    status: 405,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      allow: "GET, POST, PATCH",
    },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const context = {request, env};

    if (url.pathname === "/api/session") {
      return request.method === "GET" ? getSession(context) : methodNotAllowed();
    }

    if (url.pathname === "/api/session/login") {
      return request.method === "POST" ? login(context) : methodNotAllowed();
    }

    if (url.pathname === "/api/session/logout") {
      return request.method === "POST" ? logout(context) : methodNotAllowed();
    }

    if (url.pathname === "/api/admin/videos") {
      return request.method === "GET" ? listAdminVideos(context) : methodNotAllowed();
    }

    const statusMatch = url.pathname.match(/^\/api\/admin\/videos\/([^/]+)\/status$/);
    if (statusMatch) {
      if (request.method !== "PATCH") return methodNotAllowed();
      let id: string;
      try {
        id = decodeURIComponent(statusMatch[1]);
      } catch {
        return new Response(JSON.stringify({error: "invalid_id"}), {
          status: 400,
          headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"},
        });
      }
      return updateAdminVideoStatus({...context, params: {id}});
    }

    if (url.pathname.startsWith("/api/")) {
      return new Response(JSON.stringify({error: "not_found"}), {
        status: 404,
        headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"},
      });
    }

    return env.ASSETS.fetch(request);
  },
};
