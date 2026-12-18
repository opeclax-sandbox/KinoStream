import {PagesContext, hasSession, json, validConfig} from "../../_lib/session";

export async function onRequestGet(context: PagesContext): Promise<Response> {
  if (!validConfig(context.env)) return json({authenticated: false, configured: false}, 503);
  return json({authenticated: await hasSession(context.request, context.env), configured: true});
}
