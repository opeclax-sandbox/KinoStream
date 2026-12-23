import {proxyAdminSources, validateAdminSourceUrl} from "./functions/_lib/adminSourcesProxy";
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
    const rows=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('app_users','age_verifications','creator_profiles','live_rooms','live_events','memberships','wallet_accounts','wallet_ledger','payment_intents','payment_webhook_events','moderation_reports','auth_challenges','user_sessions')").all<{name:string}>();
    const expected=["app_users","age_verifications","creator_profiles","live_rooms","live_events","memberships","wallet_accounts","wallet_ledger","payment_intents","payment_webhook_events","moderation_reports","auth_challenges","user_sessions"];
    const found=new Set(rows.results.map(row=>row.name));
    return json({database:found.size===expected.length?"ready":"schema_incomplete",tablesReady:found.size,tablesExpected:expected.length,capabilities:{
      emailOtp:env.RESEND_API_KEY&&env.AUTH_EMAIL_FROM&&env.AUTH_SESSION_SECRET?"configured":"email_provider_secrets_required",
      ageVerification:"provider_not_configured",creatorVerification:"manual_review_required",
      liveStreaming:env.STREAM_API_TOKEN&&env.STREAM_ACCOUNT_ID?"cloudflare_stream_live":"stream_provider_secrets_required",liveChatAndReactions:"identity_and_realtime_service_required",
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
    from:env.AUTH_EMAIL_FROM,to:[email],subject:"Mã đăng nhập VITAMIN.LIVE",
    text:"Mã xác minh email VITAMIN.LIVE của bạn là "+code+". Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với bất kỳ ai.",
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
async function creatorApply(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const age=await env.DB.prepare("SELECT status FROM age_verifications WHERE user_id=? AND status='verified' AND (expires_at IS NULL OR expires_at>datetime('now')) LIMIT 1").bind(user.id).first<{status:string}>();
  if(!age)return json({error:"verified_age_required",message:"Creator applications remain closed until a compliant age-verification provider is configured."},403);
  return json({error:"creator_application_not_open",message:"Creator onboarding is not yet enabled."},503);
}

type StreamLiveInput = {uid:string;status:string|null;playback?:{hls?:string};rtmps?:{url?:string;streamKey?:string}};
async function streamRequest(env:WorkerEnv,path:string,method:"GET"|"POST"|"PUT"|"DELETE",body?:unknown):Promise<any>{
  if(!env.STREAM_API_TOKEN||!env.STREAM_ACCOUNT_ID)throw new Error("stream_provider_not_configured");
  const response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+env.STREAM_ACCOUNT_ID+"/stream/live_inputs"+path,{
    method,headers:{"authorization":"Bearer "+env.STREAM_API_TOKEN,"content-type":"application/json"},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  const data=await response.json() as {success?:boolean;result?:any};
  if(!response.ok||!data.success)throw new Error("stream_provider_request_failed");
  return data.result;
}
async function creatorForUser(env:WorkerEnv,userId:string):Promise<{id:string;handle:string;verification_status:string}|null>{
  return env.DB.prepare("SELECT id,handle,verification_status FROM creator_profiles WHERE user_id=? LIMIT 1").bind(userId).first<{id:string;handle:string;verification_status:string}>();
}
async function getLiveIngest(env:WorkerEnv,room:{id:string;playback_url:string|null},providerRoomRef:string):Promise<Response>{
  try{
    const live=await streamRequest(env,"/"+encodeURIComponent(providerRoomRef),"GET") as StreamLiveInput;
    if(!live?.rtmps?.url||!live.rtmps.streamKey)throw new Error("stream_provider_invalid_response");
    return json({roomId:room.id,provider:"cloudflare_stream",playbackUrl:live.playback?.hls||room.playback_url,ingest:{url:live.rtmps.url,streamKey:live.rtmps.streamKey},providerStatus:live.status||null});
  }catch{return json({error:"stream_provider_unavailable"},503);}
}
async function creatorLiveStart(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const creator=await creatorForUser(env,user.id);if(!creator||creator.verification_status!=="verified")return json({error:"verified_creator_required"},403);
  const age=await env.DB.prepare("SELECT 1 AS ok FROM age_verifications WHERE user_id=? AND status='verified' AND (expires_at IS NULL OR expires_at>datetime('now')) LIMIT 1").bind(user.id).first();
  if(!age)return json({error:"verified_age_required"},403);
  const body=await readJsonObject(request);
  if(!body)return json({error:"invalid_json"},400);
  if(body.roomId!==undefined){
    if(typeof body.roomId!=="string"||!body.roomId)return json({error:"invalid_room_id"},400);
    const room=await env.DB.prepare("SELECT id,provider_room_ref,playback_url FROM live_rooms WHERE id=? AND creator_id=? AND status IN ('scheduled','live') LIMIT 1").bind(body.roomId,creator.id).first<{id:string;provider_room_ref:string|null;playback_url:string|null}>();
    if(!room?.provider_room_ref)return json({error:"live_room_not_found"},404);
    return getLiveIngest(env,room,room.provider_room_ref);
  }
  const title=typeof body.title==="string"?body.title.trim():"";
  const description=typeof body.description==="string"?body.description.trim():"";
  if(title.length<3||title.length>100||description.length>500)return json({error:"invalid_live_details"},400);
  const findActive = () => env.DB.prepare("SELECT id,provider_room_ref,playback_url FROM live_rooms WHERE creator_id=? AND status IN ('scheduled','live') ORDER BY created_at DESC LIMIT 1").bind(creator.id).first<{id:string;provider_room_ref:string|null;playback_url:string|null}>();
  const reuseActive = async (active: NonNullable<Awaited<ReturnType<typeof findActive>>>) => {
    if(!active.provider_room_ref)return json({error:"active_room_has_no_provider"},409);
    return getLiveIngest(env,active,active.provider_room_ref);
  };
  const active=await findActive();
  if(active)return reuseActive(active);
  if(!env.STREAM_API_TOKEN||!env.STREAM_ACCOUNT_ID)return json({error:"stream_provider_not_configured",message:"Cloudflare Stream credentials must be configured as Worker secrets before creating a Live Input."},503);
  const roomId=crypto.randomUUID();
  let live: StreamLiveInput | undefined;
  let inserted: boolean;
  const removeInput = async (inputId: string) => {
    try { await streamRequest(env,"/"+encodeURIComponent(inputId),"DELETE"); return true; }
    catch { console.error("live_input_cleanup_failed"); return false; }
  };
  try{
    live=await streamRequest(env,"","POST",{enabled:true,preferLowLatency:false,recording:{mode:"automatic"},meta:{roomId,creatorId:creator.id,creatorHandle:creator.handle}});
    if(!live?.uid||!live.rtmps?.url||!live.rtmps.streamKey||!live.playback?.hls)throw new Error("stream_provider_invalid_response");
    const result=await env.DB.prepare(`INSERT INTO live_rooms(id,creator_id,title,description,status,stream_provider,provider_room_ref,aspect_ratio,playback_url)
      VALUES(?,?,?,?,'scheduled','cloudflare_stream',?,'9:16',?)
      ON CONFLICT(creator_id) WHERE status IN ('scheduled','live') DO NOTHING`).bind(roomId,creator.id,title,description,live.uid,live.playback.hls).run();
    if(!result.success)throw new Error("live_room_insert_failed");
    inserted=result.meta?.changes===1;
  }catch{
    if(live?.uid && !(await removeInput(live.uid)))return json({error:"live_input_cleanup_failed"},502);
    return json({error:"live_input_creation_failed"},502);
  }
  if(!inserted){
    if(!(await removeInput(live.uid)))return json({error:"live_input_cleanup_failed"},502);
    const winner=await findActive();
    return winner ? reuseActive(winner) : json({error:"active_room_changed"},409);
  }
  return json({roomId,provider:"cloudflare_stream",playbackUrl:live.playback.hls,ingest:{url:live.rtmps.url,streamKey:live.rtmps.streamKey},providerStatus:live.status||null},201);

}
async function creatorLiveEnd(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const creator=await creatorForUser(env,user.id);if(!creator||creator.verification_status!=="verified")return json({error:"verified_creator_required"},403);
  const body=await readJsonObject(request);
  if(!body)return json({error:"invalid_json"},400);
  if(typeof body.roomId!=="string")return json({error:"invalid_room_id"},400);
  const room=await env.DB.prepare("SELECT id,provider_room_ref FROM live_rooms WHERE id=? AND creator_id=? AND status IN ('scheduled','live') LIMIT 1").bind(body.roomId,creator.id).first<{id:string;provider_room_ref:string|null}>();
  if(!room)return json({error:"live_room_not_found"},404);
  try{if(room.provider_room_ref)await streamRequest(env,"/"+encodeURIComponent(room.provider_room_ref),"PUT",{enabled:false});}catch{return json({error:"stream_provider_unavailable"},503);}
  await env.DB.prepare("UPDATE live_rooms SET status='ended',ended_at=datetime('now') WHERE id=? AND creator_id=?").bind(room.id,creator.id).run();
  return json({ok:true,roomId:room.id,status:"ended"});
}
async function syncRoomStatus(env:WorkerEnv,room:{id:string;provider_room_ref:string|null;status:string}):Promise<void>{
  if(!room.provider_room_ref||!env.STREAM_API_TOKEN||!env.STREAM_ACCOUNT_ID)return;
  try{
    const live=await streamRequest(env,"/"+encodeURIComponent(room.provider_room_ref),"GET") as StreamLiveInput;
    const connected=live.status==="connected"||live.status==="reconnected";
    const nextStatus=connected?"live":"scheduled";
    if(nextStatus!==room.status){
      await env.DB.prepare("UPDATE live_rooms SET status=?,started_at=CASE WHEN ?='live' THEN COALESCE(started_at,datetime('now')) ELSE started_at END WHERE id=? AND status IN ('scheduled','live')").bind(nextStatus,nextStatus,room.id).run();
    }
  }catch{/* Keep last known state when provider polling is temporarily unavailable. */}
}

async function creatorLiveStatus(request:Request,env:WorkerEnv):Promise<Response>{
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const creator=await creatorForUser(env,user.id);if(!creator)return json({error:"creator_profile_required"},404);
  const room=await env.DB.prepare("SELECT id,title,description,status,provider_room_ref,playback_url,started_at FROM live_rooms WHERE creator_id=? AND status IN ('scheduled','live') ORDER BY created_at DESC LIMIT 1").bind(creator.id).first<{id:string;title:string;description:string;status:string;provider_room_ref:string|null;playback_url:string|null;started_at:string|null}>();
  if(room)await syncRoomStatus(env,room);
  const latest=await env.DB.prepare("SELECT id,title,description,status,playback_url,started_at FROM live_rooms WHERE id=? LIMIT 1").bind(room?.id||"").first();
  return json({creator:{id:creator.id,handle:creator.handle,verificationStatus:creator.verification_status},room:latest||null,providerConfigured:Boolean(env.STREAM_API_TOKEN&&env.STREAM_ACCOUNT_ID)});
}

async function membershipStatus(request:Request,env:WorkerEnv):Promise<Response>{
  const user=await currentUser(request,env);if(!user)return json({error:"unauthorized"},401);
  const rows=await env.DB.prepare("SELECT tier,status,starts_at,ends_at FROM memberships WHERE user_id=? ORDER BY created_at DESC LIMIT 10").bind(user.id).all();
  return json({items:rows.results,purchasesEnabled:false});
}
// Public catalog and per-source playback live on the HGXXX admin API. Proxy them
// through this Worker so the browser only ever talks to one origin and no
// workers.dev hostname is baked into the bundle.
async function proxyPublicCatalog(request:Request,env:WorkerEnv):Promise<Response>{
  const path=new URL(request.url).pathname;
  const isCatalog=path==="/api/video-catalog";
  const playbackMatch=new RegExp("^/api/video-sources/([^/]+)/playback$").exec(path);
  if(!isCatalog&&!playbackMatch)return json({error:"not_found"},404);
  try{if(!env.AI_BOT_API_BASE||new URL(env.AI_BOT_API_BASE).protocol!=="https:")return json({error:"catalog_upstream_not_configured"},503);}catch{return json({error:"catalog_upstream_not_configured"},503);}
  let upstreamPath="/api/video-catalog";
  const headers:Record<string,string>={accept:"application/json","user-agent":"KinoStream-Worker/1.0"};
  if(isCatalog){
    if(!env.ADMIN_TOKEN)return json({error:"catalog_upstream_not_configured"},503);
    upstreamPath="/api/admin/video-sources";
    headers.authorization="Bearer "+env.ADMIN_TOKEN;
  }else if(playbackMatch){
    let id:string;
    try{id=decodeURIComponent(playbackMatch[1]);}catch{return json({error:"invalid_id"},400);}
    if(!id||id.length>256||id.includes("/")||id.includes("\\")||id==="."||id==="..")return json({error:"invalid_id"},400);
    upstreamPath="/api/video-sources/"+encodeURIComponent(id)+"/playback";
  }
  try{
    if(!isCatalog){
      const upstream=await fetch(new URL(upstreamPath,env.AI_BOT_API_BASE),{method:"GET",redirect:"error",headers});
      if(!upstream.ok){console.error("KinoStream upstream API returned non-OK response",{status:upstream.status,path:upstreamPath});return json({error:"playback_unavailable"},upstream.status===404?404:502);}
      return new Response(upstream.body,{status:200,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
    }
    const sourceRows:Array<Record<string,unknown>>=[];
    const seenSourceIds=new Set<string>();
    const pageSize=500;
    let offset=0;
    for(let page=0;page<20;page++){
      const pageUrl=new URL(upstreamPath,env.AI_BOT_API_BASE);
      pageUrl.searchParams.set("limit",String(pageSize));
      pageUrl.searchParams.set("offset",String(offset));
      const upstream=await fetch(pageUrl,{method:"GET",redirect:"error",headers});
      if(!upstream.ok){console.error("KinoStream upstream API returned non-OK response",{status:upstream.status,path:upstreamPath,offset});return json({error:"catalog_unavailable"},upstream.status===404?404:502);}
      const payload=await upstream.json() as {items?:Array<Record<string,unknown>>};
      const pageItems=Array.isArray(payload.items)?payload.items:[];
      if(pageItems.length===0)break;
      let added=0;
      for(const item of pageItems){
        const sourceId=typeof item.id==="string"?item.id:"";
        if(!sourceId||seenSourceIds.has(sourceId))continue;
        seenSourceIds.add(sourceId);
        sourceRows.push(item);
        added++;
      }
      if(pageItems.length<pageSize||added===0)break;
      offset+=pageItems.length;
    }
    const items=sourceRows.flatMap((item)=>{
      const status=String(item.status||item.moderation_status||"pending_review").toLowerCase();
      if(status==="rejected"||status==="blocked"||status==="removed")return [];
      const approved=status==="approved";
      const pending=status==="pending"||status==="pending_review"||status==="processing"||status==="review";
      if(!approved&&!pending)return [];
      const id=typeof item.id==="string"?item.id:"";
      const title=typeof item.title==="string"?item.title.trim():"";
      if(!id||!title)return [];
      let metadata:Record<string,unknown>={};
      if(item.metadata&&typeof item.metadata==="object"&&!Array.isArray(item.metadata))metadata=item.metadata as Record<string,unknown>;
      else if(typeof item.metadata_json==="string"){try{const parsed=JSON.parse(item.metadata_json);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))metadata=parsed as Record<string,unknown>;}catch{/* Ignore malformed optional metadata. */}}
      const provider=typeof item.provider==="string"?item.provider:"video";
      const streamUrl=typeof item.stream_url==="string"?item.stream_url:"";
      const imageValues=[item.thumbnail_url,item.thumbnail,item.poster_url,item.poster,item.cover_url,item.cover,item.image_url,item.image,metadata.thumbnail_url,metadata.thumbnail,metadata.poster_url,metadata.poster,metadata.cover_url,metadata.cover,metadata.image_url,metadata.image];
      const directThumbnail=imageValues.find((value)=>typeof value==="string"&&value.trim().length>0);
      const streamUid=typeof metadata.stream_uid==="string"?metadata.stream_uid:"";
      const streamMatch=/^https:\/\/videodelivery\.net\/([a-zA-Z0-9_-]{8,128})\/manifest\/video\.m3u8(?:[?#].*)?$/i.exec(streamUrl);
      const cloudflareUid=/^[a-zA-Z0-9_-]{8,128}$/.test(streamUid)?streamUid:streamMatch?.[1]||"";
      const thumbnail=typeof directThumbnail==="string"?directThumbnail.trim():cloudflareUid?"https://videodelivery.net/"+encodeURIComponent(cloudflareUid)+"/thumbnails/thumbnail.jpg?time=1s":null;
      return [{id,title,description:typeof item.description==="string"?item.description:"",category:typeof item.category==="string"?item.category:"cinema",provider,stream_type:typeof item.stream_type==="string"?item.stream_type:"Protected stream",thumbnail_url:thumbnail,status:approved?"approved":"pending",created_at:typeof item.created_at==="string"?item.created_at:null}];
    });
    return json({items,total:items.length});
  }catch(error){
    const errorName=error instanceof Error?error.name:"UnknownError";
    const errorMessage=(error instanceof Error?error.message:"Unknown error").replace(new RegExp("https?://[^ ]+","g"),"<upstream-url>").split(String.fromCharCode(10)).join(" ").split(String.fromCharCode(13)).join(" ").slice(0,160);
    console.error("KinoStream upstream API request failed",{errorName,errorMessage,path:upstreamPath});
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
  if(url.pathname==="/api/creator/apply")return request.method==="POST"?creatorApply(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/me")return request.method==="GET"?creatorLiveStatus(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/live/start")return request.method==="POST"?creatorLiveStart(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/live/end")return request.method==="POST"?creatorLiveEnd(request,env):methodNotAllowed();
  if(url.pathname==="/api/me/membership")return request.method==="GET"?membershipStatus(request,env):methodNotAllowed();
  if(url.pathname.startsWith("/api/telegram/")||url.pathname.startsWith("/api/public/telegram/")){
   const telegramContext={request,env};
   if(request.method==="GET")return telegramGet(telegramContext);
   if(request.method==="POST")return telegramPost(telegramContext);
   if(request.method==="PATCH")return telegramPatch(telegramContext);
   return methodNotAllowed();
  }
  if(url.pathname==="/api/public/creators"){
   if(request.method!=="GET")return methodNotAllowed();
   try{const result=await env.DB.prepare("SELECT c.id,c.handle,c.display_name,c.bio,c.avatar_url,c.verified_at,CASE WHEN EXISTS(SELECT 1 FROM live_rooms r WHERE r.creator_id=c.id AND r.status='live') THEN 1 ELSE 0 END AS is_live FROM creator_profiles c WHERE c.verification_status='verified' ORDER BY is_live DESC,c.verified_at DESC LIMIT 50").all();return json({items:result.results});}catch{return json({error:"database_not_ready"},503);}
  }
  if(url.pathname==="/api/public/live-rooms"){
   if(request.method!=="GET")return methodNotAllowed();
   try{const pending=await env.DB.prepare("SELECT id,provider_room_ref,status FROM live_rooms WHERE status IN ('scheduled','live') AND stream_provider='cloudflare_stream' ORDER BY created_at DESC LIMIT 50").all<{id:string;provider_room_ref:string|null;status:string}>();for(const room of pending.results)await syncRoomStatus(env,room);const result=await env.DB.prepare("SELECT r.id,r.title,r.description,r.aspect_ratio,r.started_at,r.playback_url,c.handle AS creator_handle,c.display_name AS creator_name FROM live_rooms r JOIN creator_profiles c ON c.id=r.creator_id WHERE r.status='live' AND c.verification_status='verified' AND r.playback_url IS NOT NULL AND length(trim(r.playback_url))>0 ORDER BY r.started_at DESC LIMIT 50").all();return json({items:result.results,freeViewing:true,provider:"cloudflare_stream"});}catch{return json({error:"database_not_ready"},503);}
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
