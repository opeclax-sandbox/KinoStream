import {json, requireSession, sameOrigin, type Env, type PagesContext} from "../../_lib/session";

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
async function verifyConnectorRequest(context:Context):Promise<boolean>{
  const secret=context.env.TELEGRAM_INGEST_WEBHOOK_SECRET;
  const timestamp=context.request.headers.get("x-ingest-timestamp")||"";
  const supplied=context.request.headers.get("x-ingest-signature")||"";
  if(!secret||secret.length<32||!/^\\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300)return false;
  const path=new URL(context.request.url).pathname;
  const expected=await hmac(secret,timestamp+"."+context.request.method+"."+path);
  return constantTimeEqual(expected,supplied.toLowerCase());
}

function channelName(value:unknown):string|null{
  if(typeof value!=="string")return null;
  const name=value.trim().replace(/^@/,"");
  return /^[A-Za-z0-9_]{5,32}$/.test(name)?name:null;
}
function postUrlForChannel(value:unknown,channel:string,messageId:string):string|null{
  const safe=SAFE_URL(value);if(!safe)return null;
  try{
    const url=new URL(safe),parts=url.pathname.split("/").filter(Boolean);
    return url.hostname==="t.me"&&parts.length===2&&parts[0]===channel&&parts[1]===messageId?safe:null;
  }catch{return null;}
}
function captionYear(caption:string,provided:unknown):number|null{
  const candidate=Number(provided);
  if(Number.isInteger(candidate)&&candidate>=1888&&candidate<=new Date().getUTCFullYear()+1)return candidate;
  const match=caption.match(/\b(18[89]\d|19\d{2}|20\d{2}|21\d{2})\b/);
  if(!match)return null;
  const year=Number(match[1]);
  return year>=1888&&year<=new Date().getUTCFullYear()+1?year:null;
}
function captionTitle(caption:string,messageId:string,provided:unknown):string{
  const explicit=text(provided,240);if(explicit)return explicit;
  const first=caption.split(/\r?\n/).map(v=>v.replace(/<[^>]*>/g,"").replace(/[*_~`]/g,"").trim()).find(Boolean);
  return first?first.slice(0,240):"Telegram video #"+messageId;
}
async function historySource(context:Context,channel:string):Promise<string>{
  const peer="@"+channel;
  let source=await context.env.DB.prepare("SELECT id FROM telegram_sources WHERE source_type='channel' AND telegram_peer_ref=? LIMIT 1").bind(peer).first<{id:string}>();
  if(source)return source.id;
  const id=crypto.randomUUID();
  await context.env.DB.prepare("INSERT OR IGNORE INTO telegram_sources(id,label,source_type,telegram_peer_ref,connector_ref,ingest_mode,enabled,status) VALUES(?,?, 'channel', ?, 'composio-public-readonly', 'library', 0, 'pending')").bind(id,peer,peer).run();
  source=await context.env.DB.prepare("SELECT id FROM telegram_sources WHERE source_type='channel' AND telegram_peer_ref=? LIMIT 1").bind(peer).first<{id:string}>();
  if(!source)throw new Error("history_source_create_failed");
  return source.id;
}
async function importTelegramHistory(context:Context,body:Record<string,unknown>):Promise<Response>{
  const channel=channelName(body.channel);
  const items=Array.isArray(body.items)?body.items:[];
  const photos=Array.isArray(body.photos)?body.photos:[];
  if(!channel||items.length>100||photos.length>100||items.length+photos.length===0)return json({error:"invalid_history_batch"},400);
  let sourceId:string;
  try{sourceId=await historySource(context,channel);}catch{return json({error:"database_error"},503);}
  let videoCount=0,photoCount=0,rejected=0;
  for(const raw of items){
    if(!raw||typeof raw!=="object"||Array.isArray(raw)){rejected++;continue;}
    const item=raw as Record<string,unknown>;
    const id=typeof item.id==="number"&&Number.isSafeInteger(item.id)?String(item.id):text(item.id,24);
    if(!id||!/^\d{1,24}$/.test(id)){rejected++;continue;}
    const url=postUrlForChannel(item.url,channel,id);
    if(!url){rejected++;continue;}
    const caption=typeof item.caption==="string"?item.caption.slice(0,4000):typeof item.text==="string"?item.text.slice(0,4000):"";
    const title=captionTitle(caption,id,item.title);
    const date=text(item.date,48);
    const validDate=date&&Number.isFinite(Date.parse(date))?new Date(date).toISOString():null;
    const year=captionYear(caption,item.year);
    const thumbnail=SAFE_URL(item.thumbnailUrl);
    try{
      await context.env.DB.prepare("INSERT INTO telegram_media_items(id,source_id,telegram_message_ref,title,description,thumbnail_url,rights_status,moderation_status,ingest_status,telegram_post_url,caption_text,message_date,release_year) VALUES(?,?,?,?,?,?, 'pending','pending','discovered',?,?,?,?) ON CONFLICT(source_id,telegram_message_ref) DO UPDATE SET title=excluded.title,description=excluded.description,thumbnail_url=COALESCE(excluded.thumbnail_url,telegram_media_items.thumbnail_url),telegram_post_url=excluded.telegram_post_url,caption_text=excluded.caption_text,message_date=excluded.message_date,release_year=excluded.release_year,updated_at=datetime('now')").bind(crypto.randomUUID(),sourceId,id,title,caption,thumbnail,url,caption,validDate,year).run();
      videoCount++;
    }catch{rejected++;}
  }
  for(const raw of photos){
    if(!raw||typeof raw!=="object"||Array.isArray(raw)){rejected++;continue;}
    const item=raw as Record<string,unknown>;
    const id=typeof item.id==="number"&&Number.isSafeInteger(item.id)?String(item.id):text(item.id,24);
    if(!id||!/^\d{1,24}$/.test(id)){rejected++;continue;}
    const url=postUrlForChannel(item.url,channel,id);
    if(!url){rejected++;continue;}
    const caption=typeof item.caption==="string"?item.caption.slice(0,4000):typeof item.text==="string"?item.text.slice(0,4000):"";
    const date=text(item.date,48);
    const validDate=date&&Number.isFinite(Date.parse(date))?new Date(date).toISOString():null;
    const thumbnail=SAFE_URL(item.thumbnailUrl);
    try{
      await context.env.DB.prepare("INSERT INTO telegram_history_assets(id,source_id,telegram_message_ref,telegram_post_url,asset_type,caption_text,message_date,thumbnail_url) VALUES(?,?,?,?,'photo',?,?,?) ON CONFLICT(source_id,telegram_message_ref) DO UPDATE SET telegram_post_url=excluded.telegram_post_url,caption_text=excluded.caption_text,message_date=excluded.message_date,thumbnail_url=COALESCE(excluded.thumbnail_url,telegram_history_assets.thumbnail_url)").bind(crypto.randomUUID(),sourceId,id,url,caption,validDate,thumbnail).run();
      photoCount++;
    }catch{rejected++;}
  }
  return json({ok:true,sourceId,channel,processedVideos:videoCount,processedPhotos:photoCount,rejected,publication:"blocked_pending_review_and_rights",playback:"not_created"});
}

export async function onRequestGet(context:Context):Promise<Response>{
  const path=new URL(context.request.url).pathname;
  if(path==="/api/telegram/connector/sources"||path==="/api/telegram/connector/outputs"){
    if(!(await verifyConnectorRequest(context)))return json({error:"invalid_connector_signature"},401);
    try{
      const rows=path.endsWith("/sources")
        ? await context.env.DB.prepare("SELECT id,label,source_type,telegram_peer_ref,connector_ref,'library' AS ingest_mode FROM telegram_sources WHERE enabled=1 AND status!='revoked' ORDER BY created_at ASC").all()
        : await context.env.DB.prepare("SELECT id,name,output_type,target_ref FROM telegram_outputs WHERE enabled=1 AND status IN ('configured','active') AND output_type IN ('external_hls','external_api') ORDER BY created_at ASC").all();
      return json({items:rows.results});
    }catch{return json({error:"database_error"},503);}
  }
  try{
    if(path==="/api/public/telegram/media")return publicMedia(context);
    if(!["/api/telegram/sources","/api/telegram/media","/api/telegram/outputs"].includes(path))return json({error:"not_found"},404);
    const denied=await admin(context);if(denied)return denied;
    if(path==="/api/telegram/history/import")return importTelegramHistory(context,body);
  if(path==="/api/telegram/sources"){
      const rows=await context.env.DB.prepare("SELECT id,label,source_type,telegram_peer_ref,connector_ref,'library' AS ingest_mode,enabled,status,last_seen_at,last_error_code,created_at,updated_at FROM telegram_sources ORDER BY created_at DESC").all();
      return json({items:rows.results});
    }
    if(path==="/api/telegram/media"){
      const rows=await context.env.DB.prepare("SELECT m.*,s.label AS source_label FROM telegram_media_items m JOIN telegram_sources s ON s.id=m.source_id ORDER BY m.created_at DESC LIMIT 2000").all();
      return json({items:rows.results});
    }
    if(path==="/api/telegram/history/assets"){
      const rows=await context.env.DB.prepare("SELECT a.*,s.label AS source_label FROM telegram_history_assets a JOIN telegram_sources s ON s.id=a.source_id ORDER BY a.message_date DESC LIMIT 1000").all();
      return json({items:rows.results});
    }
    if(path==="/api/telegram/outputs"){
      const rows=await context.env.DB.prepare("SELECT id,name,output_type,target_ref,status,enabled,created_at,updated_at FROM telegram_outputs WHERE output_type IN ('external_hls','external_api') ORDER BY created_at ASC").all();
      return json({items:rows.results});
    }
    return json({error:"not_found"},404);
  }catch{return json({error:"database_error"},503);}
}
export async function onRequestPost(context:Context):Promise<Response>{
  const path=new URL(context.request.url).pathname;
  if(path==="/api/telegram/ingest/webhook")return ingestWebhook(context);
  if(path!=="/api/telegram/sources"&&path!=="/api/telegram/outputs")return json({error:"not_found"},404);
  const denied=await admin(context,true);if(denied)return denied;
  let body:Record<string,unknown>;try{body=await context.request.json() as Record<string,unknown>;}catch{return json({error:"invalid_json"},400);}
  if(path==="/api/telegram/sources"){
    const label=text(body.label,100),peer=text(body.telegramPeerRef,180);
    const sourceType=body.sourceType as SourceType;
    if(!label||!peer||!["channel","group","account","bot"].includes(sourceType))return json({error:"invalid_source"});
    const id=crypto.randomUUID();
    try{
      await context.env.DB.prepare("INSERT INTO telegram_sources(id,label,source_type,telegram_peer_ref,connector_ref,ingest_mode,enabled,status) VALUES(?,?,?,?,?,?,0,'pending')").bind(id,label,sourceType,peer,text(body.connectorRef,120),"library").run();
      return json({ok:true,id,status:"pending",requiresConnector:true},201);
    }catch{return json({error:"source_exists_or_database_error"},409);}
  }
  if(path==="/api/telegram/outputs"){
    const name=text(body.name,100),outputType=body.outputType as string,targetRef=text(body.targetRef,500);
    if(!name||!["external_hls","external_api"].includes(outputType))return json({error:"invalid_output"},400);
    if(targetRef&&(outputType==="external_hls"||outputType==="external_api")&&!SAFE_URL(targetRef))return json({error:"https_target_required"},400);
    try{
      const id=crypto.randomUUID();
      await context.env.DB.prepare("INSERT INTO telegram_outputs(id,name,output_type,target_ref,status,enabled) VALUES(?,?,?,?,?,0)").bind(id,name,outputType,targetRef,targetRef?"configured":"disabled").run();
      return json({ok:true,id,status:targetRef?"configured":"disabled"},201);
    }catch{return json({error:"database_error"},503);}
  }
  return json({error:"not_found"},404);
}
export async function onRequestPatch(context:Context):Promise<Response>{
  const path=new URL(context.request.url).pathname;
  const sourceMatch=path.match(/^\/api\/telegram\/sources\/([^/]+)$/);
  const reviewMatch=path.match(/^\/api\/telegram\/media\/([^/]+)\/review$/);
  const outputMatch=path.match(/^\/api\/telegram\/outputs\/([^/]+)$/);
  if(!sourceMatch&&!reviewMatch&&!outputMatch)return json({error:"not_found"},404);
  const denied=await admin(context,true);if(denied)return denied;
  let body:Record<string,unknown>;try{body=await context.request.json() as Record<string,unknown>;}catch{return json({error:"invalid_json"},400);}
  try{
    if(sourceMatch){
      const id=decodeURIComponent(sourceMatch[1]);if(!ID_RE.test(id))return json({error:"invalid_id"},400);
      const enabled=body.enabled===true?1:body.enabled===false?0:null;
      const label=body.label===undefined?null:text(body.label,100);
      await context.env.DB.prepare("UPDATE telegram_sources SET label=COALESCE(?,label),enabled=COALESCE(?,enabled),status=CASE WHEN ?=0 THEN 'disabled' WHEN ?=1 AND status='disabled' THEN 'pending' ELSE status END,updated_at=datetime('now') WHERE id=?").bind(label,enabled,enabled,enabled,id).run();
      return json({ok:true});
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
        if(!row||!["external_hls","external_api"].includes(row.output_type))return json({error:"not_found"},404);
        if((row.output_type==="external_hls"||row.output_type==="external_api")&&targetRef&&!SAFE_URL(targetRef))return json({error:"https_target_required"},400);
                await context.env.DB.prepare("UPDATE telegram_outputs SET target_ref=?,status=CASE WHEN enabled=1 THEN 'configured' ELSE status END,updated_at=datetime('now') WHERE id=?").bind(targetRef,id).run();
      }
      if(enabled!==null)await context.env.DB.prepare("UPDATE telegram_outputs SET enabled=?,status=CASE WHEN ?=0 THEN 'disabled' WHEN target_ref IS NULL THEN 'error' ELSE 'active' END,updated_at=datetime('now') WHERE id=?").bind(enabled,enabled,id).run();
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
  const supported=["source.heartbeat","source.error","media.discovered","media.ready"];
  if(!supported.includes(eventType))return json({error:"unsupported_event_type"},400);
  if(eventType==="media.discovered"||eventType==="media.ready"){
    if(!text(body.telegramMessageRef,180)||!text(body.title,240))return json({error:"invalid_media"},400);
    if(body.playbackType!==undefined&&!["hls","mp4","dash"].includes(String(body.playbackType)))return json({error:"invalid_playback_type"},400);
  }
  const payloadHash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))));
  try{
    await context.env.DB.prepare("INSERT INTO telegram_ingest_events(event_id,source_id,event_type,payload_hash) VALUES(?,?,?,?)").bind(eventId,sourceId,eventType,payloadHash).run();
  }catch{return json({ok:true,duplicate:true});}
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
  return json({error:"unsupported_event_type"},400);
}
