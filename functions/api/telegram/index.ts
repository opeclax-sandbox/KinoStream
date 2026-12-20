import {json, requireSession, sameOrigin, type Env, type PagesContext} from "../_lib/session";

interface D1Result<T> {results:T[]; success:boolean}
interface D1Statement {
  bind(...values:unknown[]):D1Statement;
  all<T=Record<string,unknown>>():Promise<D1Result<T>>;
  first<T=Record<string,unknown>>():Promise<T|null>;
  run():Promise<{success:boolean;meta?:{changes?:number}}>;
}
interface TelegramEnv extends Env {
  DB:{prepare(query:string):D1Statement};
  TELEGRAM_INGEST_WEBHOOK_SECRET?:string;
}
type Context=PagesContext & {env:TelegramEnv};
type SourceType="channel"|"group"|"account"|"bot";
type IngestMode="library"|"live"|"both";
const ID_RE=/^[a-zA-Z0-9_-]{8,80}$/;
const SAFE_URL=(value:unknown):string|null=>{
  if(typeof value!=="string"||value.length>2048)return null;
  try{const u=new URL(value);return u.protocol==="https:"?u.toString():null;}catch{return null;}
};
const text=(value:unknown,max=180):string|null=>typeof value==="string"&&value.trim().length>0&&value.trim().length<=max?value.trim():null;
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
async function hmac(secret:string,value:string):Promise<string>{
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value))));
}
function constantTimeEqual(a:string,b:string):boolean{
  if(a.length!==b.length)return false;let out=0;for(let i=0;i<a.length;i++)out|=a.charCodeAt(i)^b.charCodeAt(i);return out===0;
}
async function admin(context:Context,write=false):Promise<Response|null>{
  if(write&&!sameOrigin(context.request))return json({error:"forbidden_origin"},403);
  return requireSession(context);
}
async function publicMedia(context:Context):Promise<Response>{
  const rows=await context.env.DB.prepare("SELECT id,title,description,mime_type,duration_seconds,thumbnail_url,playback_url,playback_type,published_at FROM telegram_media_items WHERE moderation_status='approved' AND rights_status='authorized' AND ingest_status='ready' AND playback_url IS NOT NULL ORDER BY published_at DESC LIMIT 100").all();
  return json({items:rows.results});
}
async function publicLive(context:Context):Promise<Response>{
  const rows=await context.env.DB.prepare("SELECT id,title,status,playback_url,playback_type,started_at FROM telegram_live_sessions WHERE status='live' AND moderation_status='approved' AND rights_status='authorized' AND playback_url IS NOT NULL ORDER BY started_at DESC LIMIT 50").all();
  return json({items:rows.results});
}
async function verifyConnectorRequest(context:Context):Promise<boolean>{
  const secret=context.env.TELEGRAM_INGEST_WEBHOOK_SECRET;
  const timestamp=context.request.headers.get("x-ingest-timestamp")||"";
  const supplied=context.request.headers.get("x-ingest-signature")||"";
  if(!secret||secret.length<32||!/^\\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300)return false;
  const path=new URL(context.request.url).pathname;
  const expected=await hmac(secret,timestamp+"."+context.request.method+"."+path);
  return constantTimeEqual(expected,supplied.toLowerCase());
}
export async function onRequestGet(context:Context):Promise<Response>{
  const path=new URL(context.request.url).pathname;
  if(path==="/api/telegram/connector/sources"||path==="/api/telegram/connector/outputs"){
    if(!(await verifyConnectorRequest(context)))return json({error:"invalid_connector_signature"},401);
    try{
      const rows=path.endsWith("/sources")
        ? await context.env.DB.prepare("SELECT id,label,source_type,telegram_peer_ref,connector_ref,ingest_mode FROM telegram_sources WHERE enabled=1 AND status!='revoked' ORDER BY created_at ASC").all()
        : await context.env.DB.prepare("SELECT id,name,output_type,target_ref FROM telegram_outputs WHERE enabled=1 AND status IN ('configured','active') ORDER BY created_at ASC").all();
      return json({items:rows.results});
    }catch{return json({error:"database_error"},503);}
  }
  try{
    if(path==="/api/public/telegram/media")return publicMedia(context);
    if(path==="/api/public/telegram/live")return publicLive(context);
    const denied=await admin(context);if(denied)return denied;
    if(path==="/api/telegram/sources"){
      const rows=await context.env.DB.prepare("SELECT id,label,source_type,telegram_peer_ref,connector_ref,ingest_mode,enabled,status,last_seen_at,last_error_code,created_at,updated_at FROM telegram_sources ORDER BY created_at DESC").all();
      return json({items:rows.results});
    }
    if(path==="/api/telegram/media"){
      const rows=await context.env.DB.prepare("SELECT m.*,s.label AS source_label FROM telegram_media_items m JOIN telegram_sources s ON s.id=m.source_id ORDER BY m.created_at DESC LIMIT 250").all();
      return json({items:rows.results});
    }
    if(path==="/api/telegram/live"){
      const rows=await context.env.DB.prepare("SELECT l.*,s.label AS source_label FROM telegram_live_sessions l JOIN telegram_sources s ON s.id=l.source_id ORDER BY l.created_at DESC LIMIT 100").all();
      return json({items:rows.results});
    }
    if(path==="/api/telegram/outputs"){
      const rows=await context.env.DB.prepare("SELECT id,name,output_type,target_ref,status,enabled,created_at,updated_at FROM telegram_outputs ORDER BY created_at ASC").all();
      return json({items:rows.results});
    }
    return json({error:"not_found"},404);
  }catch{return json({error:"database_error"},503);}
}
export async function onRequestPost(context:Context):Promise<Response>{
  const path=new URL(context.request.url).pathname;
  if(path==="/api/telegram/ingest/webhook")return ingestWebhook(context);
  const denied=await admin(context,true);if(denied)return denied;
  let body:Record<string,unknown>;try{body=await context.request.json() as Record<string,unknown>;}catch{return json({error:"invalid_json"},400);}
  if(path==="/api/telegram/sources"){
    const label=text(body.label,100),peer=text(body.telegramPeerRef,180);
    const sourceType=body.sourceType as SourceType,ingestMode=body.ingestMode as IngestMode;
    if(!label||!peer||!["channel","group","account","bot"].includes(sourceType)||!["library","live","both"].includes(ingestMode))return json({error:"invalid_source"});
    const id=crypto.randomUUID();
    try{
      await context.env.DB.prepare("INSERT INTO telegram_sources(id,label,source_type,telegram_peer_ref,connector_ref,ingest_mode,enabled,status) VALUES(?,?,?,?,?,?,0,'pending')").bind(id,label,sourceType,peer,text(body.connectorRef,120),ingestMode).run();
      return json({ok:true,id,status:"pending",requiresConnector:true},201);
    }catch{return json({error:"source_exists_or_database_error"},409);}
  }
  if(path==="/api/telegram/outputs"){
    const name=text(body.name,100),outputType=body.outputType as string,targetRef=text(body.targetRef,500);
    if(!name||!["vitamin_live","external_hls","external_api","rtmp"].includes(outputType))return json({error:"invalid_output"},400);
    if(outputType==="rtmp"&&targetRef)return json({error:"rtmp_target_ref_must_be_set_by_stream_bridge",message:"Register the RTMP output without credentials; the streaming bridge supplies its opaque target reference."},400);
    if(targetRef&&(outputType==="external_hls"||outputType==="external_api")&&!SAFE_URL(targetRef))return json({error:"https_target_required"},400);
    try{
      const id=crypto.randomUUID();
      await context.env.DB.prepare("INSERT INTO telegram_outputs(id,name,output_type,target_ref,status,enabled) VALUES(?,?,?,?,?,0)").bind(id,name,outputType,targetRef,outputType==="vitamin_live"?"configured":targetRef?"configured":"disabled").run();
      return json({ok:true,id,status:targetRef||outputType==="vitamin_live"?"configured":"disabled"},201);
    }catch{return json({error:"database_error"},503);}
  }
  return json({error:"not_found"},404);
}
export async function onRequestPatch(context:Context):Promise<Response>{
  const denied=await admin(context,true);if(denied)return denied;
  const path=new URL(context.request.url).pathname;
  let body:Record<string,unknown>;try{body=await context.request.json() as Record<string,unknown>;}catch{return json({error:"invalid_json"},400);}
  const sourceMatch=path.match(/^\/api\/telegram\/sources\/([^/]+)$/);
  const reviewMatch=path.match(/^\/api\/telegram\/media\/([^/]+)\/review$/);
  const outputMatch=path.match(/^\/api\/telegram\/outputs\/([^/]+)$/);
  try{
    if(sourceMatch){
      const id=decodeURIComponent(sourceMatch[1]);if(!ID_RE.test(id))return json({error:"invalid_id"},400);
      const enabled=body.enabled===true?1:body.enabled===false?0:null;
      const label=body.label===undefined?null:text(body.label,100);
      const mode=body.ingestMode===undefined?null:body.ingestMode;
      if(body.ingestMode!==undefined&&!["library","live","both"].includes(String(mode)))return json({error:"invalid_ingest_mode"},400);
      await context.env.DB.prepare("UPDATE telegram_sources SET label=COALESCE(?,label),ingest_mode=COALESCE(?,ingest_mode),enabled=COALESCE(?,enabled),status=CASE WHEN ?=0 THEN 'disabled' WHEN ?=1 AND status='disabled' THEN 'pending' ELSE status END,updated_at=datetime('now') WHERE id=?").bind(label,mode,enabled,enabled,enabled,id).run();
      return json({ok:true});
    }
    const liveReviewMatch=path.match(/^\/api\/telegram\/live\/([^/]+)\/review$/);
    if(liveReviewMatch){
      const id=decodeURIComponent(liveReviewMatch[1]);
      const moderation=body.moderationStatus,rights=body.rightsStatus;
      if(!["approved","blocked","pending"].includes(String(moderation))||!["authorized","rejected","expired","pending"].includes(String(rights)))return json({error:"invalid_review_state"},400);
      await context.env.DB.prepare("UPDATE telegram_live_sessions SET moderation_status=?,rights_status=?,updated_at=datetime('now') WHERE id=?").bind(moderation,rights,id).run();
      return json({ok:true,publicPlayback:moderation==="approved"&&rights==="authorized"});
    }
    if(reviewMatch){
      const id=decodeURIComponent(reviewMatch[1]);
      const moderation=body.moderationStatus,rights=body.rightsStatus;
      if(!["approved","blocked","pending"].includes(String(moderation))||!["authorized","rejected","pending","expired"].includes(String(rights)))return json({error:"invalid_review_state"},400);
      const approved=moderation==="approved"&&rights==="authorized";
      await context.env.DB.prepare("UPDATE telegram_media_items SET moderation_status=?,rights_status=?,published_at=CASE WHEN ? THEN COALESCE(published_at,datetime('now')) ELSE NULL END,updated_at=datetime('now') WHERE id=?").bind(moderation,rights,approved?1:0,id).run();
      return json({ok:true,publishable:approved});
    }
    if(outputMatch){
      const id=decodeURIComponent(outputMatch[1]),enabled=body.enabled===true?1:body.enabled===false?0:null;
      const targetRef=body.targetRef===undefined?null:text(body.targetRef,500);
      if(enabled===null&&body.targetRef===undefined)return json({error:"enabled_or_target_required"},400);
      if(body.targetRef!==undefined){
        const row=await context.env.DB.prepare("SELECT output_type FROM telegram_outputs WHERE id=?").bind(id).first<{output_type:string}>();
        if(!row)return json({error:"not_found"},404);
        if((row.output_type==="external_hls"||row.output_type==="external_api")&&targetRef&&!SAFE_URL(targetRef))return json({error:"https_target_required"},400);
        if(row.output_type==="rtmp"&&targetRef&&targetRef.length>180)return json({error:"invalid_bridge_target_ref"},400);
        await context.env.DB.prepare("UPDATE telegram_outputs SET target_ref=?,status=CASE WHEN enabled=1 THEN 'configured' ELSE status END,updated_at=datetime('now') WHERE id=?").bind(targetRef,id).run();
      }
      if(enabled!==null)await context.env.DB.prepare("UPDATE telegram_outputs SET enabled=?,status=CASE WHEN ?=0 THEN 'disabled' WHEN target_ref IS NULL AND output_type!='vitamin_live' THEN 'error' ELSE 'active' END,updated_at=datetime('now') WHERE id=?").bind(enabled,enabled,id).run();
      return json({ok:true});
    }
    return json({error:"not_found"},404);
  }catch{return json({error:"database_error"},503);}
}
async function ingestWebhook(context:Context):Promise<Response>{
  const secret=context.env.TELEGRAM_INGEST_WEBHOOK_SECRET;
  if(!secret||secret.length<32)return json({error:"webhook_not_configured"},503);
  const timestamp=context.request.headers.get("x-ingest-timestamp")||"";
  const supplied=context.request.headers.get("x-ingest-signature")||"";
  if(!/^\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300)return json({error:"stale_webhook"},401);
  const raw=await context.request.text();
  const expected=await hmac(secret,timestamp+"."+raw);
  if(!constantTimeEqual(expected,supplied.toLowerCase()))return json({error:"invalid_signature"},401);
  if(raw.length>256_000)return json({error:"payload_too_large"},413);
  let body:Record<string,unknown>;try{body=JSON.parse(raw) as Record<string,unknown>;}catch{return json({error:"invalid_json"},400);}
  const eventId=text(body.eventId,120),sourceId=text(body.sourceId,80),eventType=text(body.eventType,60);
  if(!eventId||!sourceId||!eventType)return json({error:"invalid_event"},400);
  const source=await context.env.DB.prepare("SELECT id,enabled,ingest_mode FROM telegram_sources WHERE id=? AND status!='revoked' LIMIT 1").bind(sourceId).first<{id:string;enabled:number;ingest_mode:string}>();
  if(!source||!source.enabled)return json({error:"source_not_enabled"},403);
  const supported=["source.heartbeat","source.error","media.discovered","media.ready","live.started","live.updated","live.ended","output.ready","output.error"];
  if(!supported.includes(eventType))return json({error:"unsupported_event_type"},400);
  if(eventType==="media.discovered"||eventType==="media.ready"){
    if(!text(body.telegramMessageRef,180)||!text(body.title,240))return json({error:"invalid_media"},400);
    if(body.playbackType!==undefined&&!["hls","mp4","dash"].includes(String(body.playbackType)))return json({error:"invalid_playback_type"},400);
  }
  if(eventType==="live.started"||eventType==="live.updated"||eventType==="live.ended"){
    if(!text(body.sessionId,80))return json({error:"invalid_live_session"},400);
  }
  const payloadHash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))));
  try{
    await context.env.DB.prepare("INSERT INTO telegram_ingest_events(event_id,source_id,event_type,payload_hash) VALUES(?,?,?,?)").bind(eventId,sourceId,eventType,payloadHash).run();
  }catch{return json({ok:true,duplicate:true});}
  if(eventType==="output.ready"||eventType==="output.error"){
    const outputId=text(body.outputId,80);
    if(!outputId)return json({error:"invalid_output_event"},400);
    if(eventType==="output.ready"){
      const targetRef=text(body.targetRef,500);
      if(!targetRef)return json({error:"missing_output_target_ref"},400);
      await context.env.DB.prepare("UPDATE telegram_outputs SET target_ref=?,status='configured',updated_at=datetime('now') WHERE id=?").bind(targetRef,outputId).run();
    }else{
      await context.env.DB.prepare("UPDATE telegram_outputs SET status='error',updated_at=datetime('now') WHERE id=?").bind(outputId).run();
    }
    return json({ok:true});
  }
  if(eventType==="source.heartbeat"){
    await context.env.DB.prepare("UPDATE telegram_sources SET status='connected',last_seen_at=datetime('now'),last_error_code=NULL,updated_at=datetime('now') WHERE id=?").bind(sourceId).run();
    return json({ok:true});
  }
  if(eventType==="source.error"){
    await context.env.DB.prepare("UPDATE telegram_sources SET status='degraded',last_seen_at=datetime('now'),last_error_code=?,updated_at=datetime('now') WHERE id=?").bind(text(body.errorCode,80)||"connector_error",sourceId).run();
    return json({ok:true});
  }
  if(eventType==="media.discovered"||eventType==="media.ready"){
    const messageRef=text(body.telegramMessageRef,180),title=text(body.title,240),playback=SAFE_URL(body.playbackUrl),playbackType=body.playbackType;
    if(!messageRef||!title)return json({error:"invalid_media"},400);
    if(playbackType!==undefined&&!["hls","mp4","dash"].includes(String(playbackType)))return json({error:"invalid_playback_type"},400);
    const id=crypto.randomUUID();
    await context.env.DB.prepare("INSERT INTO telegram_media_items(id,source_id,telegram_message_ref,title,description,mime_type,duration_seconds,file_size_bytes,thumbnail_url,playback_url,playback_type,ingest_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source_id,telegram_message_ref) DO UPDATE SET title=excluded.title,description=excluded.description,mime_type=excluded.mime_type,duration_seconds=excluded.duration_seconds,file_size_bytes=excluded.file_size_bytes,thumbnail_url=excluded.thumbnail_url,playback_url=excluded.playback_url,playback_type=excluded.playback_type,ingest_status=excluded.ingest_status,updated_at=datetime('now')").bind(id,sourceId,messageRef,title,text(body.description,2000)||"",text(body.mimeType,100),Number.isInteger(body.durationSeconds)?body.durationSeconds:null,Number.isInteger(body.fileSizeBytes)?body.fileSizeBytes:null,SAFE_URL(body.thumbnailUrl),playback,playbackType||null,eventType==="media.ready"&&playback?"ready":"queued").run();
    return json({ok:true});
  }
  if(eventType==="live.started"||eventType==="live.updated"||eventType==="live.ended"){
    const sessionId=text(body.sessionId,80),title=text(body.title,240)||"Telegram Live",playback=SAFE_URL(body.playbackUrl);
    if(!sessionId)return json({error:"invalid_live_session"},400);
    if(eventType==="live.started"){
      await context.env.DB.prepare("INSERT INTO telegram_live_sessions(id,source_id,title,status,ingest_ref,playback_url,playback_type,started_at) VALUES(?,?,?,'live',?,?,?,datetime('now')) ON CONFLICT(id) DO UPDATE SET status='live',playback_url=excluded.playback_url,playback_type=excluded.playback_type,updated_at=datetime('now')").bind(sessionId,sourceId,title,text(body.ingestRef,180),playback,body.playbackType==="dash"?"dash":"hls").run();
    }else{
      await context.env.DB.prepare("UPDATE telegram_live_sessions SET status=?,playback_url=COALESCE(?,playback_url),ended_at=CASE WHEN ?='ended' THEN datetime('now') ELSE ended_at END,updated_at=datetime('now') WHERE id=? AND source_id=?").bind(eventType==="live.ended"?"ended":"live",playback,eventType==="live.ended"?"ended":"live",sessionId,sourceId).run();
    }
    return json({ok:true});
  }
  return json({error:"unsupported_event_type"},400);
}
