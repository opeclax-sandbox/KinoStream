import {json, type Env, type PagesContext} from "../../../_lib/session";

interface D1Result<T> {results:T[]; success:boolean}
interface D1Statement {
  bind(...values:unknown[]):D1Statement;
  all<T=Record<string,unknown>>():Promise<D1Result<T>>;
}
type TelegramPublicEnv = Env & {DB:{prepare(query:string):D1Statement}};
type Context = PagesContext & {env:TelegramPublicEnv};

export async function onRequestGet(context:Context):Promise<Response>{
  try{
    const rows=await context.env.DB.prepare(
      "SELECT id,title,status,playback_url,playback_type,started_at FROM telegram_live_sessions WHERE status='live' AND moderation_status='approved' AND rights_status='authorized' AND playback_url IS NOT NULL ORDER BY started_at DESC LIMIT 50"
    ).all();
    return json({items:rows.results});
  }catch{
    return json({error:"database_error"},503);
  }
}
