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
      "SELECT id,title,description,mime_type,duration_seconds,thumbnail_url,playback_url,playback_type,published_at FROM telegram_media_items WHERE moderation_status='approved' AND rights_status='authorized' AND ingest_status='ready' AND playback_url IS NOT NULL ORDER BY published_at DESC LIMIT 100"
    ).all();
    return json({items:rows.results});
  }catch{
    return json({error:"database_error"},503);
  }
}
