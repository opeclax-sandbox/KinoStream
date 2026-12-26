import {proxyAdminPoster, proxyAdminSources, validateAdminSourceUrl} from "./functions/_lib/adminSourcesProxy";
import {onRequestPost as createStreamDirectUpload} from "./functions/api/admin/stream/direct-upload";
import {onRequestGet as getStreamUploadStatus} from "./functions/api/admin/stream/status";
import type {Env} from "./functions/_lib/session";
import {onRequestGet as getSession} from "./functions/api/session";
import {onRequestPost as adminLogin} from "./functions/api/session/login";
import {onRequestPost as adminLogout} from "./functions/api/session/logout";
import {onRequestGet as listAdminVideos} from "./functions/api/admin/videos";
import {onRequestPatch as updateAdminVideoStatus} from "./functions/api/admin/videos/[id]/status";
import {onRequestGet as telegramGet, onRequestPost as telegramPost, onRequestPatch as telegramPatch} from "./functions/api/telegram";

interface D1Result<T> { results: T[]; success: boolean; meta?: {changes?: number} }
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{success: boolean; meta?: {changes?: number}}>;
}
interface D1Database {
  prepare(query: string): D1Statement;
  batch<T = Record<string, unknown>>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}
type WorkerEnv = Env & {
  ASSETS: {fetch(request: Request): Promise<Response>};
  DB: D1Database;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  AUTH_SESSION_SECRET?: string;
  TELEGRAM_INGEST_WEBHOOK_SECRET?: string;
  STREAM_ACCOUNT_ID?: string;
  STREAM_API_TOKEN?: string;
  HXX_VIDEO_API_BASE?: string;
  STORAGE_VIDEO_API_BASE?: string;
  VERCEL_AUTOMATION_BYPASS_SECRET?: string;
};
type UserRow = {id:string; email_normalized:string; display_name:string|null; role:string; account_status:string};
const encoder = new TextEncoder();
const USER_COOKIE = "__Host-vitamin_live_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const OTP_TTL_MINUTES = 10;

function json(data: unknown, status = 200, extra: Record<string,string> = {}): Response {
  return new Response(JSON.stringify(data), {status, headers: {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff", ...extra,
  }});
}
async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body !== null && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}
function methodNotAllowed(): Response { return json({error:"method_not_allowed"},405); }
function sameOrigin(request: Request): boolean {
  const origin=request.headers.get("origin");
  return Boolean(origin && origin===new URL(request.url).origin);
}
function randomHex(size:number):string {
  const bytes=crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
function generateOtpCode():string {
  const sample=new Uint32Array(1);
  let value:number;
  // Sample 20 bits uniformly and retry values outside the six-digit range.
  do {
    value=crypto.getRandomValues(sample)[0]&0xFFFFF;
  } while(value>=1_000_000);
  return String(value).padStart(6,"0");
}
async function sha256(value:string):Promise<string> {
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(value)));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}
function normalizeEmail(value:unknown):string|null {
  if(typeof value!=="string") return null;
  const email=value.trim().toLowerCase();
  if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}
function userCookie(token:string,maxAge=SESSION_TTL_SECONDS):string {
  return USER_COOKIE+"="+token+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+maxAge;
}
function clearUserCookie():string { return userCookie("",0); }
function getUserToken(request:Request):string|null {
  const raw=request.headers.get("cookie")||"";
  return raw.split(";").map(v=>v.trim()).find(v=>v.startsWith(USER_COOKIE+"="))?.slice(USER_COOKIE.length+1)||null;
}
async function currentUser(request:Request,env:WorkerEnv):Promise<UserRow|null> {
  const token=getUserToken(request);
  if(!token || !env.DB) return null;
  const tokenHash=await sha256(token);
  return env.DB.prepare("SELECT u.id,u.email_normalized,u.display_name,u.role,u.account_status FROM user_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>datetime('now') AND u.account_status='active' LIMIT 1").bind(tokenHash).first<UserRow>();
}
async function platformStatus(env: WorkerEnv): Promise<Response> {
  try {
    const rows=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('app_users','age_verifications','memberships','wallet_accounts','wallet_ledger','payment_intents','payment_webhook_events','moderation_reports','auth_challenges','user_sessions')").all<{name:string}>();
    const expected=["app_users","age_verifications","memberships","wallet_accounts","wallet_ledger","payment_intents","payment_webhook_events","moderation_reports","auth_challenges","user_sessions"];
    const found=new Set(rows.results.map(row=>row.name));
    return json({database:found.size===expected.length?"ready":"schema_incomplete",tablesReady:found.size,tablesExpected:expected.length,capabilities:{
      emailOtp:env.RESEND_API_KEY&&env.AUTH_EMAIL_FROM&&env.AUTH_SESSION_SECRET?"configured":"email_provider_secrets_required",
      ageVerification:"provider_not_configured",
      gifts:"disabled",payments:"disabled",coinIssuance:"disabled",memberships:"not_activated",
    }},found.size===expected.length?200:503);
  } catch { return json({database:"unavailable",error:"database_not_ready"},503); }
}
async function authStatus(env:WorkerEnv):Promise<Response>{
  const configured=Boolean(env.RESEND_API_KEY&&env.AUTH_EMAIL_FROM&&env.AUTH_SESSION_SECRET&&env.AUTH_SESSION_SECRET.length>=32);
  return json({method:"email_otp",configured,registration:"email_verified_on_first_successful_otp",message:configured?"Email OTP is available.":"Email OTP is disabled until RESEND_API_KEY, AUTH_EMAIL_FROM and AUTH_SESSION_SECRET are configured."},configured?200:503);
}
async function sendOtpEmail(env:WorkerEnv,email:string,code:string):Promise<boolean>{
  if(!env.RESEND_API_KEY||!env.AUTH_EMAIL_FROM) return false;
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"authorization":"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({
    from:env.AUTH_EMAIL_FROM,to:[email],subject:"Mã đăng nhập KinoStream",
    text:"Mã xác minh email KinoStream của bạn là "+code+". Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với bất kỳ ai.",
  })});
  return response.ok;
}
async function startEmailOtp(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request)) return json({error:"forbidden_origin"},403);
  if(!env.RESEND_API_KEY||!env.AUTH_EMAIL_FROM||!env.AUTH_SESSION_SECRET||env.AUTH_SESSION_SECRET.length<32) return json({error:"email_auth_not_configured",message:"Email OTP is unavailable until the mail provider and session secret are configured."},503);
  const body=await readJsonObject(request);
  if(!body)return json({error:"invalid_json"},400);
  const email=normalizeEmail(body.email); if(!email) return json({error:"invalid_email"},400);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const ipHash=await sha256(env.AUTH_SESSION_SECRET+":"+ip);
  const code=generateOtpCode();
  const id=crypto.randomUUID();
  const codeHash=await sha256(env.AUTH_SESSION_SECRET+":"+id+":"+code);
  const exceedsQuota = `(SELECT COUNT(*) FROM auth_challenges WHERE email_normalized=?1
    AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')) >= 5
    OR (SELECT COUNT(*) FROM auth_challenges WHERE request_ip_hash=?2
    AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')) >= 15`;
  const coolingDown = `EXISTS (SELECT 1 FROM auth_challenges WHERE email_normalized=?1
    AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-60 seconds'))`;
  // D1 runs the batch as one transaction. A denied insert cannot retire earlier codes.
  const [admission, inserted] = await env.DB.batch<{error: string | null}>([
    env.DB.prepare(`SELECT CASE WHEN ${exceedsQuota} THEN 'rate_limited'
      WHEN ${coolingDown} THEN 'please_wait_before_retry' END AS error`).bind(email,ipHash),
    env.DB.prepare(`INSERT INTO auth_challenges(id,email_normalized,code_hash,request_ip_hash,expires_at)
      SELECT ?3,?1,?4,?2,datetime('now','+10 minutes')
      WHERE NOT (${exceedsQuota}) AND NOT (${coolingDown})`).bind(email,ipHash,id,codeHash),
    env.DB.prepare(`UPDATE auth_challenges SET consumed_at=datetime('now'),attempts=5
      WHERE email_normalized=? AND consumed_at IS NULL AND id<>?
      AND EXISTS (SELECT 1 FROM auth_challenges WHERE id=?)`).bind(email,id,id),
  ]);
  if(inserted.meta?.changes!==1){
    const error=admission.results[0]?.error;
    return error ? json({error},429) : json({error:"challenge_creation_failed"},503);
  }
  try{
    const sent=await sendOtpEmail(env,email,code);
    if(!sent){await env.DB.prepare("UPDATE auth_challenges SET consumed_at=datetime('now'),attempts=5 WHERE id=?").bind(id).run();return json({error:"email_delivery_failed"},502);}
  }catch{
    await env.DB.prepare("UPDATE auth_challenges SET consumed_at=datetime('now'),attempts=5 WHERE id=?").bind(id).run();
    return json({error:"email_delivery_failed"},502);
  }
  return json({ok:true,challengeId:id,expiresInSeconds:OTP_TTL_MINUTES*60,message:"A verification code has been sent if the address is deliverable."});
}
async function verifyEmailOtp(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request)) return json({error:"forbidden_origin"},403);
  if(!env.AUTH_SESSION_SECRET||env.AUTH_SESSION_SECRET.length<32) return json({error:"auth_not_configured"},503);
  const body=await readJsonObject(request);
  if(!body)return json({error:"invalid_json"},400);
  if(typeof body.challengeId!=="string"||typeof body.code!=="string"||!/^\d{6}$/.test(body.code)) return json({error:"invalid_code"},400);
  const challenge=await env.DB.prepare("SELECT id,email_normalized,code_hash,attempts,expires_at,consumed_at FROM auth_challenges WHERE id=? LIMIT 1").bind(body.challengeId).first<{id:string;email_normalized:string;code_hash:string;attempts:number;expires_at:string;consumed_at:string|null}>();
  if(!challenge||challenge.consumed_at||challenge.attempts>=5||Date.parse(challenge.expires_at)<=Date.now()) return json({error:"challenge_expired_or_invalid"},400);
  const supplied=await sha256(env.AUTH_SESSION_SECRET+":"+challenge.id+":"+body.code);
  // Verify a MAC over the existing digest so outstanding challenges keep their format.
  const key=await crypto.subtle.importKey("raw",encoder.encode(env.AUTH_SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
  const expected=await crypto.subtle.sign("HMAC",key,encoder.encode(challenge.code_hash));
  if(!(await crypto.subtle.verify("HMAC",key,expected,encoder.encode(supplied)))){
    await env.DB.prepare("UPDATE auth_challenges SET attempts=attempts+1 WHERE id=? AND consumed_at IS NULL").bind(challenge.id).run();
    return json({error:"invalid_code"},401);
  }
  const claimed=await env.DB.prepare(`UPDATE auth_challenges SET consumed_at=datetime('now')
    WHERE id=? AND consumed_at IS NULL AND attempts<5 AND julianday(expires_at)>julianday('now')`).bind(challenge.id).run();
  if(!claimed.success||claimed.meta?.changes!==1)return json({error:"challenge_expired_or_invalid"},400);
  const email=challenge.email_normalized;
  const account=await env.DB.prepare(`INSERT INTO app_users(id,email_normalized,display_name,role,account_status,email_verified_at)
    VALUES(?,?,?,'member','active',datetime('now'))
    ON CONFLICT(email_normalized) DO UPDATE SET email_verified_at=COALESCE(app_users.email_verified_at,excluded.email_verified_at)
    RETURNING id,role,account_status`).bind(crypto.randomUUID(),email,email.split("@")[0].slice(0,64)).first<Pick<UserRow,"id"|"role"|"account_status">>();
  if(!account)return json({error:"account_creation_failed"},503);
  if(account.account_status!=="active")return json({error:"account_not_active",message:"Tài khoản của bạn không hoạt động. Vui lòng liên hệ bộ phận hỗ trợ."},403);
  const userId=account.id;
  await env.DB.prepare("INSERT OR IGNORE INTO wallet_accounts(user_id,currency,coin_balance,status) VALUES(?,'VND',0,'disabled')").bind(userId).run();
  const token=randomHex(32), tokenHash=await sha256(token);
  await env.DB.prepare("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))").bind(tokenHash,userId).run();
  return json({ok:true,user:{id:userId,email:challenge.email_normalized,role:account.role}},200,{"set-cookie":userCookie(token)});
}
async function getUserMe(request:Request,env:WorkerEnv):Promise<Response>{
  const user=await currentUser(request,env);
  if(!user)return json({authenticated:false},401);
  return json({authenticated:true,user:{id:user.id,email:user.email_normalized,displayName:user.display_name,role:user.role}});
}
async function logoutUser(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const token=getUserToken(request);
  if(token)await env.DB.prepare("UPDATE user_sessions SET revoked_at=datetime('now') WHERE token_hash=? AND revoked_at IS NULL").bind(await sha256(token)).run();
  return json({ok:true},200,{"set-cookie":clearUserCookie()});
}
async function updateProfile(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const body=await readJsonObject(request);
  if(!body)return json({error:"invalid_json"},400);
  if(typeof body.displayName!=="string"||body.displayName.trim().length<2||body.displayName.trim().length>64)return json({error:"invalid_display_name"},400);
  await env.DB.prepare("UPDATE app_users SET display_name=?,updated_at=datetime('now') WHERE id=?").bind(body.displayName.trim(),user.id).run();
  return json({ok:true,displayName:body.displayName.trim()});
}
async function membershipStatus(request:Request,env:WorkerEnv):Promise<Response>{
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const rows=await env.DB.prepare("SELECT tier,status,starts_at,ends_at FROM memberships WHERE user_id=? ORDER BY created_at DESC LIMIT 10").bind(user.id).all();
  return json({items:rows.results,purchasesEnabled:false});
}
function isSafePlaybackUrl(value:unknown):value is string{
  if(typeof value!=="string"||!value.trim())return false;
  try{
    const url=new URL(value.trim());
    return url.protocol==="https:"&&Boolean(url.hostname)&&!url.username&&!url.password;
  }catch{return false;}
}
function normalizeWorkerPlaybackSources(value:unknown):Array<Record<string,string>>{
  if(!Array.isArray(value))return [];
  const seen=new Set<string>();
  const sources:Array<Record<string,string>>=[];
  for(const candidate of value){
    if(!candidate||typeof candidate!=="object"||Array.isArray(candidate))continue;
    const source=candidate as Record<string,unknown>;
    if(!isSafePlaybackUrl(source.url))continue;
    const url=source.url.trim();
    if(seen.has(url))continue;
    seen.add(url);
    sources.push({
      url,
      ...(typeof source.type==="string"?{type:source.type.slice(0,80)}:{}),
      ...(typeof source.label==="string"?{label:source.label.slice(0,120)}:{}),
    });
  }
  return sources;
}
function isApprovedPublicVod(item:Record<string,unknown>):boolean{
  if(String(item.status||item.moderation_status||"").toLowerCase()!=="approved")return false;
  // Never publish a catalog card unless the upstream has a verified, playable HTTPS source.
  if(item.playback_available!==true)return false;
  let metadata:Record<string,unknown>={};
  if(typeof item.metadata_json==="string"&&item.metadata_json.trim()){
    try{const parsed=JSON.parse(item.metadata_json);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))metadata=parsed as Record<string,unknown>;else return false;}catch{return false;}
  }
  if(item.metadata&&typeof item.metadata==="object"&&!Array.isArray(item.metadata))metadata={...metadata,...item.metadata as Record<string,unknown>};
  const sources=[item,metadata];
  const truthy=(value:unknown)=>value===true||value===1||value==="1"||value==="true";
  const liveFlags=["isLive","is_live","live","is_live_stream","isLiveStream","live_enabled"];
  if(sources.some((source)=>liveFlags.some((key)=>truthy(source[key]))))return false;
  const liveMarkers=new Set(["live","livestream","live_stream","stream_live","telegram_live","streaming","on_air","đang_live"]);
  const liveFields=["type","kind","media_type","content_type","stream_type","playback_type","status","category","room_type","live_status"];
  if(sources.some((source)=>liveFields.some((key)=>{
    const value=source[key];
    if(typeof value!=="string")return false;
    const normalized=value.trim().toLowerCase().replace(/[\s-]+/g,"_");
    return liveMarkers.has(normalized)||normalized.includes("telegram_live");
  })))return false;
  const identityText=[item.title,item.description,metadata.title,metadata.description].filter((value)=>typeof value==="string").join(" ");
  if(/\b(live|livestream)\b|trực tiếp|phát trực tiếp/i.test(identityText))return false;
  const sourceUrls=[item.stream_url,item.source_url,item.manifest_url,metadata.stream_url,metadata.source_url,metadata.manifest_url];
  if(sourceUrls.some((value)=>typeof value==="string"&&/\/live-bvc\/|\/live\//i.test(value)))return false;
  return true;
}

async function proxyPublicCatalog(request:Request,env:WorkerEnv):Promise<Response>{
  const path=new URL(request.url).pathname;
  const isCatalog=path==="/api/video-catalog";
  const playbackMatch=new RegExp("^/api/video-sources/([^/]+)/playback$").exec(path);
  if(!isCatalog&&!playbackMatch)return json({error:"not_found"},404);

  // Prefer the HXX API when configured. It owns rights, publication, age,
  // consent and safe-source verification; the legacy AI Bot API is fallback only.
  const hxxBase=typeof env.HXX_VIDEO_API_BASE==="string"?env.HXX_VIDEO_API_BASE.trim():"";
  const useHxx=Boolean(hxxBase);
  const apiBase=useHxx?hxxBase:env.AI_BOT_API_BASE;
  const storageBase=typeof env.STORAGE_VIDEO_API_BASE==="string"?env.STORAGE_VIDEO_API_BASE.trim():"";
  if(!apiBase&&(!isCatalog||!storageBase))return json({error:"catalog_upstream_not_configured"},503);
  const headers:Record<string,string>={accept:"application/json","user-agent":"KinoStream-Worker/1.0"};
  if(useHxx&&env.VERCEL_AUTOMATION_BYPASS_SECRET)headers["x-vercel-protection-bypass"]=env.VERCEL_AUTOMATION_BYPASS_SECRET;
  try{
    if(isCatalog){
      const params=new URL(request.url).searchParams;
      const requestedLimit=Number(params.get("limit")||(useHxx?100:200));
      const limit=Number.isFinite(requestedLimit)?Math.min(useHxx?100:200,Math.max(1,Math.floor(requestedLimit))):(useHxx?100:200);
      const requestedOffset=Number(params.get("offset")||0);
      const offset=Number.isFinite(requestedOffset)?Math.max(0,Math.floor(requestedOffset)):0;
      let approvedItems:Array<Record<string,unknown>>=[];
      let upstreamTotal=0;
      let upstreamHasMore=false;
      if(apiBase){
        try{
          const upstreamUrl=useHxx?new URL("/api/videos",apiBase):new URL("/api/video-catalog",apiBase);
          if(useHxx){
            upstreamUrl.searchParams.set("page",String(Math.floor(offset/limit)+1));
            upstreamUrl.searchParams.set("limit",String(limit));
          }else{
            upstreamUrl.searchParams.set("limit",String(limit));
            upstreamUrl.searchParams.set("offset",String(offset));
          }
          const upstream=await fetch(upstreamUrl,{method:"GET",redirect:"error",headers});
          if(!upstream.ok)throw new Error("CATALOG_UPSTREAM_HTTP_"+upstream.status);
          const payload=await upstream.json() as {items?:Array<Record<string,unknown>>;total?:number;has_more?:boolean};
          const raw=Array.isArray(payload.items)?payload.items:[];
          approvedItems=raw.flatMap((source)=>{
            const item=useHxx?{
              ...source,
              status:"approved",
              playback_available:source.playback_available===true,
              stream_type:source.playback_type,
              thumbnail_url:source.poster_url,
              provider:"HXX",
            }:source;
            if(!isApprovedPublicVod(item))return [];
            const id=typeof item.id==="string"?item.id:"";
            const title=typeof item.title==="string"?item.title.trim():"";
            if(!id||!title)return [];
            const thumbnail=typeof item.thumbnail_url==="string"&&isSafePlaybackUrl(item.thumbnail_url)?item.thumbnail_url.trim():null;
            if(useHxx&&!thumbnail)return [];
            if(useHxx&&!["mp4","hls"].includes(String(item.stream_type||"").toLowerCase()))return [];
            return [{
              id,title,
              description:typeof item.description==="string"?item.description:"",
              category:typeof item.category==="string"?item.category:"cinema",
              provider:typeof item.provider==="string"?item.provider:"video",
              stream_type:typeof item.stream_type==="string"?item.stream_type:"Protected VOD",
              thumbnail_url:thumbnail,
              status:"approved",
              created_at:typeof item.created_at==="string"?item.created_at:null,
            }];
          });
          upstreamTotal=Number.isFinite(Number(payload.total))?Number(payload.total):offset+approvedItems.length;
          upstreamHasMore=payload.has_more===true;
        }catch(error){
          console.error("KinoStream primary catalog unavailable",{useHxx,error:String(error)});
          if(!storageBase)return json({error:"catalog_unavailable"},502);
        }
      }
      let storageItems:Array<Record<string,unknown>>=[];
      let storageTotal=0;
      if(storageBase){
        try{
          const base=new URL(storageBase);
          if(base.protocol!=="https:")throw new Error("STORAGE_API_MUST_USE_HTTPS");
          const storageUrl=new URL("/api/videos",base);
          const storageResponse=await fetch(storageUrl,{method:"GET",redirect:"error",headers});
          if(!storageResponse.ok)throw new Error("STORAGE_CATALOG_HTTP_"+storageResponse.status);
          const storagePayload=await storageResponse.json() as {videos?:Array<Record<string,unknown>>;total?:number};
          const allStorage=Array.isArray(storagePayload.videos)?storagePayload.videos:[];
          storageTotal=Number.isFinite(Number(storagePayload.total))?Number(storagePayload.total):allStorage.length;
          storageItems=allStorage.slice(offset,offset+limit).flatMap((source)=>{
            const id=typeof source.id==="string"?source.id.trim():"";
            const title=typeof source.name==="string"?source.name.trim():"";
            const mime=typeof source.mime_type==="string"?source.mime_type:"";
            const mediaUrl=typeof source.url==="string"?source.url:"";
            if(!id||!title||!mime.startsWith("video/")||!isSafePlaybackUrl(mediaUrl))return [];
            const thumbnail=typeof source.thumbnail_url==="string"&&isSafePlaybackUrl(source.thumbnail_url)?source.thumbnail_url:null;
            const originalPath=typeof source.original_path==="string"?source.original_path:"";
            return [{
              id:"storage:"+id,
              title,
              description:originalPath,
              category:"cinema",
              category_label:"Storage Library",
              provider:"OPECLAX Cloud Storage",
              stream_type:mime,
              thumbnail_url:thumbnail,
              status:"pending",
              playback_available:false,
              source_library:"storage",
              created_at:typeof source.created_at==="string"?source.created_at:null,
            }];
          });
        }catch(error){
          console.error("KinoStream Storage library unavailable",{error:String(error)});
          if(!apiBase)return json({error:"storage_library_unavailable"},502);
        }
      }
      const items=[...approvedItems,...storageItems];
      const total=Math.max(upstreamTotal,storageTotal);
      const hasMore=upstreamHasMore||offset+limit<storageTotal;
      return json({items,total,limit,offset,has_more:hasMore,sources:{approved:approvedItems.length,storage:storageItems.length}},200,{"cache-control":"no-store","x-content-type-options":"nosniff"});
    }

    if(!apiBase)return json({error:"playback_upstream_not_configured"},503);
    let id:string;
    try{id=decodeURIComponent(playbackMatch![1]);}catch{return json({error:"invalid_id"},400);}
    if(!id||id.length>256||id.includes("/")||id.includes("\\")||id==="."||id==="..")return json({error:"invalid_id"},400);

    const upstreamUrl=useHxx
      ?new URL("/api/videos/"+encodeURIComponent(id)+"/playback",apiBase)
      :new URL("/api/video-sources/"+encodeURIComponent(id)+"/playback",apiBase);
    const upstream=await fetch(upstreamUrl,{method:"GET",redirect:"error",headers});
    if(!upstream.ok){
      const status=[403,404,423].includes(upstream.status)?upstream.status:502;
      const error=upstream.status===403||upstream.status===423?"playback_not_authorized":"playback_unavailable";
      let reason:string|undefined;
      try{const body=await upstream.json() as {reason?:unknown};if(typeof body.reason==="string")reason=body.reason;}catch{/* non-JSON error */}
      console.error("KinoStream upstream playback request was rejected",{status:upstream.status,useHxx,reason});
      return json({error,...(reason?{reason}:{})},status);
    }

    const payload=await upstream.json() as Record<string,unknown>;
    if(useHxx){
      const player=payload.player&&typeof payload.player==="object"&&!Array.isArray(payload.player)
        ?payload.player as Record<string,unknown>:null;
      const kind=typeof player?.kind==="string"?player.kind.toLowerCase():"";
      const playerUrl=player?.url;
      if(!player||!["mp4","hls"].includes(kind)||!isSafePlaybackUrl(playerUrl)){
        return json({error:"playback_source_missing",reason:"unsupported_or_invalid_hxx_player"},502);
      }
      const url=playerUrl.trim();
      const lowerPath=new URL(url).pathname.toLowerCase();
      if((kind==="hls"&&!lowerPath.endsWith(".m3u8"))||(kind==="mp4"&&!lowerPath.endsWith(".mp4"))){
        return json({error:"playback_source_missing",reason:"hxx_player_format_mismatch"},502);
      }
      return json({
        video_id:id,
        stream_url:url,
        sources:[{url,type:kind==="hls"?"application/vnd.apple.mpegurl":"video/mp4",label:kind.toUpperCase()}],
      },200,{"cache-control":"no-store","x-content-type-options":"nosniff"});
    }

    const primary=isSafePlaybackUrl(payload.stream_url)?payload.stream_url.trim():null;
    const sources=normalizeWorkerPlaybackSources(payload.sources);
    if(!primary&&sources.length===0)return json({error:"playback_source_missing",message:"No valid HTTPS playback URL was returned by the upstream provider."},502);
    if(primary)payload.stream_url=primary;
    else delete payload.stream_url;
    if(Array.isArray(payload.sources))payload.sources=sources;
    return json(payload,200,{"cache-control":"no-store","x-content-type-options":"nosniff"});
  }catch(error){
    const errorName=error instanceof Error?error.name:"UnknownError";
    const errorMessage=(error instanceof Error?error.message:"Unknown error").replace(new RegExp("https?://[^ ]+","g"),"<upstream-url>").split(String.fromCharCode(10)).join(" ").split(String.fromCharCode(13)).join(" ").slice(0,160);
    console.error("KinoStream upstream API request failed",{errorName,errorMessage,path,useHxx});
    return json({error:isCatalog?"catalog_unavailable":"playback_unavailable"},502);
  }
}

export default {
 async fetch(request:Request,env:WorkerEnv):Promise<Response>{
  const url=new URL(request.url),context={request,env};
  if(url.pathname==="/api/session")return request.method==="GET"?getSession(context):methodNotAllowed();
  if(url.pathname==="/api/session/login")return request.method==="POST"?adminLogin(context):methodNotAllowed();
  if(url.pathname==="/api/session/logout")return request.method==="POST"?adminLogout(context):methodNotAllowed();
  if(url.pathname==="/api/admin/video-sources/validate")return request.method==="POST"?validateAdminSourceUrl(context):methodNotAllowed();
  if(url.pathname==="/api/admin/poster")return request.method==="GET"?proxyAdminPoster(context):methodNotAllowed();
  if(url.pathname==="/api/admin/video-sources"||url.pathname.startsWith("/api/admin/video-sources/"))return proxyAdminSources(context);
  if(url.pathname==="/api/admin/videos")return request.method==="GET"?listAdminVideos(context):methodNotAllowed();
  const streamStatusMatch=url.pathname.match(new RegExp("^/api/admin/stream/([^/]+)/status$"));
  if(streamStatusMatch){
    if(request.method!=="GET")return methodNotAllowed();
    let uid:string;
    try{uid=decodeURIComponent(streamStatusMatch[1]);}catch{return json({error:"invalid_stream_uid"},400);}
    return getStreamUploadStatus({...context,params:{uid}});
  }
  if(url.pathname==="/api/admin/stream/direct-upload")return request.method==="POST"?createStreamDirectUpload(context):methodNotAllowed();
  const statusMatch=url.pathname.match(/^\/api\/admin\/videos\/([^/]+)\/status$/);
  if(statusMatch){if(request.method!=="PATCH")return methodNotAllowed();let id:string;try{id=decodeURIComponent(statusMatch[1]);}catch{return json({error:"invalid_id"},400);}return updateAdminVideoStatus({...context,params:{id}});}
  if(url.pathname==="/api/platform/status")return request.method==="GET"?platformStatus(env):methodNotAllowed();
  if(url.pathname==="/api/auth/status")return request.method==="GET"?authStatus(env):methodNotAllowed();
  if(url.pathname==="/api/auth/email/start")return request.method==="POST"?startEmailOtp(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/email/verify")return request.method==="POST"?verifyEmailOtp(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/me")return request.method==="GET"?getUserMe(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/logout")return request.method==="POST"?logoutUser(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/profile")return request.method==="PATCH"?updateProfile(request,env):methodNotAllowed();
  if(url.pathname==="/api/me/membership")return request.method==="GET"?membershipStatus(request,env):methodNotAllowed();
   if(url.pathname.startsWith("/api/telegram/")||url.pathname.startsWith("/api/public/telegram/")){
   const telegramContext={request,env};
   if(request.method==="GET")return telegramGet(telegramContext);
   if(request.method==="POST")return telegramPost(telegramContext);
   if(request.method==="PATCH")return telegramPatch(telegramContext);
   return methodNotAllowed();
  }
if(url.pathname==="/api/video-catalog"||/^\/api\/video-sources\/[^/]+\/playback$/.test(url.pathname)){
   if(request.method!=="GET")return methodNotAllowed();
   return proxyPublicCatalog(request,env);
  }
  if(url.pathname==="/api/age-verification/start")return request.method==="POST"?json({error:"age_verification_provider_not_configured",message:"Self-declaration is not accepted as age verification. Access remains restricted until an approved provider is configured."},503):methodNotAllowed();
  if(url.pathname.startsWith("/api/payments/")||url.pathname==="/api/wallet/checkout")return request.method==="POST"?json({error:"payments_disabled",message:"Checkout, coin issuance and membership activation are disabled in this Preview."},503):methodNotAllowed();
  if(url.pathname.startsWith("/api/"))return json({error:"not_found"},404);
  return env.ASSETS.fetch(request);
 }
};
