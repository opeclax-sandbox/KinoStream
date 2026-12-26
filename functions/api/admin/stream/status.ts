import {PagesContext, json, requireSession} from "../../../_lib/session";

type StreamStatusEnv = PagesContext["env"] & {
  STREAM_ACCOUNT_ID?: string;
  STREAM_API_TOKEN?: string;
  STREAM?: {
    video(id: string): {
      details(): Promise<{
        id?: string;
        readyToStream?: boolean;
        status?: {state?: string; pctComplete?: string; errorReasonCode?: string; errorReasonText?: string};
      }>;
    };
  };
};

type StreamVideoResponse = {
  success?: boolean;
  result?: {
    uid?: string;
    readyToStream?: boolean;
    status?: {
      state?: string;
      pctComplete?: string | number;
      errorReasonCode?: string;
      errorReasonText?: string;
    };
  };
};

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;

  const uid = context.params?.uid || "";
  if (!/^[a-f0-9]{32}$/i.test(uid)) return json({error: "invalid_stream_uid"}, 400);

  const env = context.env as StreamStatusEnv;
  if (!env.STREAM_API_TOKEN && env.STREAM?.video) {
    try {
      const video = await env.STREAM.video(uid).details();
      const state = video.status?.state || "unknown";
      const rawPercent = video.status?.pctComplete;
      const parsedPercent = rawPercent === undefined ? null : Number(rawPercent);
      const pctComplete = parsedPercent !== null && Number.isFinite(parsedPercent)
        ? Math.max(0, Math.min(100, parsedPercent))
        : null;
      const readyToStream = video.readyToStream === true;
      return json({
        uid,
        state,
        pctComplete,
        readyToStream,
        readyForPublication: state === "ready" && readyToStream && (pctComplete === null || pctComplete >= 100),
        errorReasonCode: video.status?.errorReasonCode || null,
        errorReasonText: video.status?.errorReasonText || null,
      });
    } catch {
      return json({error: "stream_status_unavailable"}, 502);
    }
  }

  if (!env.STREAM_ACCOUNT_ID || !env.STREAM_API_TOKEN) {
    return json({error: "stream_provider_not_configured"}, 503);
  }

  try {
    const response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
        encodeURIComponent(env.STREAM_ACCOUNT_ID) + "/stream/" + encodeURIComponent(uid),
      {
        method: "GET",
        redirect: "error",
        headers: {
          authorization: "Bearer " + env.STREAM_API_TOKEN,
          accept: "application/json",
        },
      },
    );

    let payload: StreamVideoResponse;
    try {
      payload = await response.json() as StreamVideoResponse;
    } catch {
      return json({error: "stream_provider_invalid_response"}, 502);
    }

    if (!response.ok || !payload.success || !payload.result) {
      return json({error: "stream_status_unavailable"}, response.status === 404 ? 404 : 502);
    }

    const state = payload.result.status?.state || "unknown";
    const rawPercent = payload.result.status?.pctComplete;
    const parsedPercent = rawPercent === undefined || rawPercent === null ? null : Number(rawPercent);
    const pctComplete = parsedPercent !== null && Number.isFinite(parsedPercent)
      ? Math.max(0, Math.min(100, parsedPercent))
      : null;
    const readyForPublication =
      state === "ready" &&
      payload.result.readyToStream === true &&
      (pctComplete === null || pctComplete >= 100);

    return json({
      uid,
      state,
      pctComplete,
      readyToStream: payload.result.readyToStream === true,
      readyForPublication,
      errorReasonCode: payload.result.status?.errorReasonCode || null,
      errorReasonText: payload.result.status?.errorReasonText || null,
    });
  } catch {
    return json({error: "stream_status_unavailable"}, 502);
  }
}
