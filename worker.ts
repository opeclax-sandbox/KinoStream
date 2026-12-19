import type {Env} from "./functions/_lib/session";
import {onRequestGet as getSession} from "./functions/api/session";
import {onRequestPost as adminLogin} from "./functions/api/session/login";
import {onRequestPost as adminLogout} from "./functions/api/session/logout";
import {onRequestGet as listAdminVideos} from "./functions/api/admin/videos";
import {onRequestPatch as updateAdminVideoStatus} from "./functions/api/admin/videos/[id]/status";

interface D1Result<T> { results: T[]; success: boolean }
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{success: boolean; meta?: {changes?: number}}>;
}
interface D1Database { prepare(query: string): D1Statement; }
type WorkerEnv = Env & {
  ASSETS: {fetch(request: Request): Promise<Response>};
  DB: D1Database;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  AUTH_SESSION_SECRET?: string;
  STREAM_API_TOKEN?: string;
  STREAM_ACCOUNT_ID?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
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

async function passwordDigest(password:string,saltHex:string):Promise<string>{
  const salt=new Uint8Array(saltHex.match(/.{2}/g)!.map(x=>parseInt(x,16)));
  const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},key,256);
  return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,"0")).join("");
}
async function issueMemberSession(env:WorkerEnv,userId:string):Promise<{token:string}>{
  const token=randomHex(32),tokenHash=await sha256(token);
  await env.DB.prepare("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))").bind(tokenHash,userId).run();
  return {token};
}
async function passwordRegister(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const body=await readJsonObject(request);if(!body)return json({error:"invalid_json"},400);
  const email=normalizeEmail(body.email),password=body.password;
  if(!email||typeof password!=="string"||password.length<10||password.length>128)return json({error:"invalid_credentials"},400);
  const existing=await env.DB.prepare("SELECT id FROM app_users WHERE email_normalized=? LIMIT 1").bind(email).first<{id:string}>();
  if(existing)return json({error:"account_exists"},409);
  const userId=crypto.randomUUID(),salt=randomHex(16),hash=await passwordDigest(password,salt);
  try{
    await env.DB.prepare("INSERT INTO app_users(id,email_normalized,display_name,role,account_status,email_verified_at,password_hash) VALUES(?,?,?,'member','active',NULL,?)").bind(userId,email,email.split("@")[0].slice(0,64),salt+":"+hash).run();
    await env.DB.prepare("INSERT OR IGNORE INTO wallet_accounts(user_id,currency,coin_balance,status) VALUES(?,'VND',0,'disabled')").bind(userId).run();
    const session=await issueMemberSession(env,userId);
    return json({ok:true,user:{id:userId,email,role:"member"}},201,{"set-cookie":userCookie(session.token)});
  }catch{return json({error:"registration_failed"},409);}
}
async function passwordLogin(request:Request,env:WorkerEnv):Promise<Response>{
  if(!sameOrigin(request))return json({error:"forbidden_origin"},403);
  const body=await readJsonObject(request);if(!body)return json({error:"invalid_json"},400);
  const email=normalizeEmail(body.email),password=body.password;
  if(!email||typeof password!=="string"||password.length>128)return json({error:"invalid_credentials"},401);
  const user=await env.DB.prepare("SELECT id,password_hash,role,account_status FROM app_users WHERE email_normalized=? LIMIT 1").bind(email).first<{id:string;password_hash:string|null;role:string;account_status:string}>();
  if(!user?.password_hash||user.account_status!=="active"||user.role!=="member")return json({error:"invalid_credentials"},401);
  const [salt,expected]=user.password_hash.split(":");
  if(!salt||!expected||await passwordDigest(password,salt)!==expected)return json({error:"invalid_credentials"},401);
  const session=await issueMemberSession(env,user.id);
  return json({ok:true,user:{id:user.id,email,role:user.role}},200,{"set-cookie":userCookie(session.token)});
}
function oauthRedirectUri(request:Request,provider:"google"|"github"):string{
  return new URL("/api/auth/"+provider+"/callback",request.url).toString();
}
async function oauthStart(request:Request,env:WorkerEnv,provider:"google"|"github"):Promise<Response>{
  if(!env[provider==="google"?"GOOGLE_CLIENT_ID":"GITHUB_CLIENT_ID"]||!env[provider==="google"?"GOOGLE_CLIENT_SECRET":"GITHUB_CLIENT_SECRET"])return json({error:"oauth_not_configured"},503);
  const state=randomHex(32),stateHash=await sha256(state);
  await env.DB.prepare("INSERT INTO oauth_states(state_hash,provider,expires_at) VALUES(?,?,datetime('now','+10 minutes'))").bind(stateHash,provider).run();
  const clientId=provider==="google"?env.GOOGLE_CLIENT_ID!:env.GITHUB_CLIENT_ID!;
  const url=provider==="google"?new URL("https://accounts.google.com/o/oauth2/v2/auth"):new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id",clientId);url.searchParams.set("redirect_uri",oauthRedirectUri(request,provider));
  url.searchParams.set("response_type","code");url.searchParams.set("state",state);
  if(provider==="google"){url.searchParams.set("scope","openid email profile");url.searchParams.set("prompt","select_account");}
  else url.searchParams.set("scope","read:user user:email");
  return new Response(null,{status:302,headers:{location:url.toString(),"cache-control":"no-store"}});
}
async function oauthCallback(request:Request,env:WorkerEnv,provider:"google"|"github"):Promise<Response>{
  const url=new URL(request.url),state=url.searchParams.get("state"),code=url.searchParams.get("code");
  if(!state||!code||url.searchParams.has("error"))return json({error:"oauth_denied_or_invalid"},400);
  const stateHash=await sha256(state);
  const valid=await env.DB.prepare("SELECT state_hash FROM oauth_states WHERE state_hash=? AND provider=? AND consumed_at IS NULL AND expires_at>datetime('now') LIMIT 1").bind(stateHash,provider).first();
  if(!valid)return json({error:"oauth_state_invalid"},400);
  const consumed=await env.DB.prepare("UPDATE oauth_states SET consumed_at=datetime('now') WHERE state_hash=? AND consumed_at IS NULL").bind(stateHash).run();
  if(!consumed.meta?.changes)return json({error:"oauth_state_replayed"},400);
  const id=provider==="google"?env.GOOGLE_CLIENT_ID:env.GITHUB_CLIENT_ID;
  const secret=provider==="google"?env.GOOGLE_CLIENT_SECRET:env.GITHUB_CLIENT_SECRET;
  if(!id||!secret)return json({error:"oauth_not_configured"},503);
  const tokenResponse=await fetch(provider==="google"?"https://oauth2.googleapis.com/token":"https://github.com/login/oauth/access_token",{
    method:"POST",headers:{"content-type":"application/json","accept":"application/json"},
    body:JSON.stringify({client_id:id,client_secret:secret,code,redirect_uri:oauthRedirectUri(request,provider),grant_type:"authorization_code"})
  });
  const tokenData=await tokenResponse.json() as {access_token?:string};
  if(!tokenResponse.ok||!tokenData.access_token)return json({error:"oauth_token_exchange_failed"},401);
  let providerId="",email="";
  if(provider==="google"){
    const r=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{authorization:"Bearer "+tokenData.access_token}});
    const p=await r.json() as {sub?:string;email?:string;email_verified?:boolean};
    if(!r.ok||!p.sub||!p.email||p.email_verified!==true)return json({error:"verified_email_required"},401);
    providerId=p.sub;email=p.email;
  }else{
    const headers={authorization:"Bearer "+tokenData.access_token,"user-agent":"VITAMIN.LIVE","accept":"application/vnd.github+json"};
    const [ur,er]=await Promise.all([fetch("https://api.github.com/user",{headers}),fetch("https://api.github.com/user/emails",{headers})]);
    const profile=await ur.json() as {id?:number|string};
    const emails=await er.json() as Array<{email:string;primary:boolean;verified:boolean}>;
    const primary=Array.isArray(emails)?emails.find(e=>e.primary&&e.verified):undefined;
    if(!ur.ok||!er.ok||!profile.id||!primary)return json({error:"verified_email_required"},401);
    providerId=String(profile.id);email=primary.email;
  }
  const normalized=normalizeEmail(email);if(!normalized)return json({error:"invalid_provider_email"},401);
  const linked=await env.DB.prepare("SELECT user_id FROM oauth_accounts WHERE provider=? AND provider_user_id=? LIMIT 1").bind(provider,providerId).first<{user_id:string}>();
  let userId=linked?.user_id;
  if(!userId){
    const existing=await env.DB.prepare("SELECT id FROM app_users WHERE email_normalized=? LIMIT 1").bind(normalized).first<{id:string}>();
    userId=existing?.id||crypto.randomUUID();
    if(!existing)await env.DB.prepare("INSERT INTO app_users(id,email_normalized,display_name,role,account_status,email_verified_at) VALUES(?,?,?,'member','active',datetime('now'))").bind(userId,normalized,normalized.split("@")[0].slice(0,64)).run();
    else await env.DB.prepare("UPDATE app_users SET email_verified_at=COALESCE(email_verified_at,datetime('now')) WHERE id=?").bind(userId).run();
    await env.DB.prepare("INSERT OR IGNORE INTO oauth_accounts(provider,provider_user_id,user_id,email_normalized) VALUES(?,?,?,?)").bind(provider,providerId,userId,normalized).run();
  }
  const active=await env.DB.prepare("SELECT id FROM app_users WHERE id=? AND account_status='active' AND role='member' LIMIT 1").bind(userId).first();
  if(!active)return json({error:"account_unavailable"},403);
  await env.DB.prepare("INSERT OR IGNORE INTO wallet_accounts(user_id,currency,coin_balance,status) VALUES(?,'VND',0,'disabled')").bind(userId).run();
  const session=await issueMemberSession(env,userId);
  return new Response(null,{status:302,headers:{location:new URL("/",request.url).toString(),"set-cookie":userCookie(session.token),"cache-control":"no-store"}});
}

async function authStatus(env:WorkerEnv):Promise<Response>{
  const configured=Boolean(env.RESEND_API_KEY&&env.AUTH_EMAIL_FROM&&env.AUTH_SESSION_SECRET&&env.AUTH_SESSION_SECRET.length>=32);
  return json({methods:["email_password","google","github"],emailOtp:"disabled",passwordRegistration:"enabled",oauth:{google:Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET),github:Boolean(env.GITHUB_CLIENT_ID&&env.GITHUB_CLIENT_SECRET)}});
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
  const recentEmail=await env.DB.prepare("SELECT COUNT(*) AS count FROM auth_challenges WHERE email_normalized=? AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')").bind(email).first<{count:number}>();
  const recentIp=await env.DB.prepare("SELECT COUNT(*) AS count FROM auth_challenges WHERE request_ip_hash=? AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')").bind(ipHash).first<{count:number}>();
  const latest=await env.DB.prepare("SELECT created_at FROM auth_challenges WHERE email_normalized=? ORDER BY created_at DESC LIMIT 1").bind(email).first<{created_at:string}>();
  if((recentEmail?.count||0)>=5 || (recentIp?.count||0)>=15) return json({error:"rate_limited"},429);
  if(latest && Date.now()-Date.parse(latest.created_at)<60000) return json({error:"please_wait_before_retry"},429);
  await env.DB.prepare("UPDATE auth_challenges SET consumed_at=datetime('now'),attempts=5 WHERE email_normalized=? AND consumed_at IS NULL").bind(email).run();
  const code=generateOtpCode();
  const id=crypto.randomUUID();
  const codeHash=await sha256(env.AUTH_SESSION_SECRET+":"+id+":"+code);
  await env.DB.prepare("INSERT INTO auth_challenges(id,email_normalized,code_hash,request_ip_hash,expires_at) VALUES(?,?,?,?,datetime('now','+10 minutes'))").bind(id,email,codeHash,ipHash).run();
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
  if(supplied!==challenge.code_hash){
    await env.DB.prepare("UPDATE auth_challenges SET attempts=attempts+1 WHERE id=? AND consumed_at IS NULL").bind(challenge.id).run();
    return json({error:"invalid_code"},401);
  }
  await env.DB.prepare("UPDATE auth_challenges SET consumed_at=datetime('now') WHERE id=? AND consumed_at IS NULL").bind(challenge.id).run();
  const existing=await env.DB.prepare("SELECT id,role FROM app_users WHERE email_normalized=? LIMIT 1").bind(challenge.email_normalized).first<{id:string;role:string}>();
  const userId=existing?.id||crypto.randomUUID();
  if(!existing){
    const displayName=challenge.email_normalized.split("@")[0].slice(0,64);
    await env.DB.prepare("INSERT INTO app_users(id,email_normalized,display_name,role,account_status,email_verified_at) VALUES(?,?,?,'member','active',datetime('now'))").bind(userId,challenge.email_normalized,displayName).run();
  } else {
    await env.DB.prepare("UPDATE app_users SET email_verified_at=COALESCE(email_verified_at,datetime('now')) WHERE id=?").bind(userId).run();
  }
  await env.DB.prepare("INSERT OR IGNORE INTO wallet_accounts(user_id,currency,coin_balance,status) VALUES(?,'VND',0,'disabled')").bind(userId).run();
  const token=randomHex(32), tokenHash=await sha256(token);
  await env.DB.prepare("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))").bind(tokenHash,userId).run();
  return json({ok:true,user:{id:userId,email:challenge.email_normalized,role:existing?.role||"member"}},200,{"set-cookie":userCookie(token)});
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
async function streamRequest(env:WorkerEnv,path:string,method:"GET"|"POST",body?:unknown):Promise<any>{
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
  const active=await env.DB.prepare("SELECT id,provider_room_ref,playback_url FROM live_rooms WHERE creator_id=? AND status IN ('scheduled','live') ORDER BY created_at DESC LIMIT 1").bind(creator.id).first<{id:string;provider_room_ref:string|null;playback_url:string|null}>();
  if(active?.provider_room_ref)return getLiveIngest(env,active,active.provider_room_ref);
  if(!env.STREAM_API_TOKEN||!env.STREAM_ACCOUNT_ID)return json({error:"stream_provider_not_configured",message:"Cloudflare Stream credentials must be configured as Worker secrets before creating a Live Input."},503);
  const roomId=crypto.randomUUID();
  try{
    const live=await streamRequest(env,"","POST",{enabled:true,preferLowLatency:false,recording:{mode:"off"},meta:{roomId,creatorId:creator.id,creatorHandle:creator.handle}});
    if(!live?.uid||!live?.rtmps?.url||!live?.rtmps?.streamKey||!live?.playback?.hls)throw new Error("stream_provider_invalid_response");
    await env.DB.prepare("INSERT INTO live_rooms(id,creator_id,title,description,status,stream_provider,provider_room_ref,aspect_ratio,playback_url) VALUES(?,?,?,?, 'scheduled','cloudflare_stream',?,'9:16',?)").bind(roomId,creator.id,title,description,live.uid,live.playback.hls).run();
    return json({roomId,provider:"cloudflare_stream",playbackUrl:live.playback.hls,ingest:{url:live.rtmps.url,streamKey:live.rtmps.streamKey},providerStatus:live.status||null},201);
  }catch{return json({error:"live_input_creation_failed"},502);}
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
  try{if(room.provider_room_ref)await streamRequest(env,"/"+encodeURIComponent(room.provider_room_ref)+"/disable","POST");}catch{return json({error:"stream_provider_unavailable"},503);}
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
export default {
 async fetch(request:Request,env:WorkerEnv):Promise<Response>{
  const url=new URL(request.url),context={request,env};
  if(url.pathname==="/api/session")return request.method==="GET"?getSession(context):methodNotAllowed();
  if(url.pathname==="/api/session/login")return request.method==="POST"?adminLogin(context):methodNotAllowed();
  if(url.pathname==="/api/session/logout")return request.method==="POST"?adminLogout(context):methodNotAllowed();
  if(url.pathname==="/api/admin/videos")return request.method==="GET"?listAdminVideos(context):methodNotAllowed();
  const statusMatch=url.pathname.match(/^\/api\/admin\/videos\/([^/]+)\/status$/);
  if(statusMatch){if(request.method!=="PATCH")return methodNotAllowed();let id:string;try{id=decodeURIComponent(statusMatch[1]);}catch{return json({error:"invalid_id"},400);}return updateAdminVideoStatus({...context,params:{id}});}
  if(url.pathname==="/api/platform/status")return request.method==="GET"?platformStatus(env):methodNotAllowed();
  if(url.pathname==="/api/auth/status")return request.method==="GET"?authStatus(env):methodNotAllowed();
  if(url.pathname==="/api/auth/email/start"||url.pathname==="/api/auth/email/verify")return json({error:"otp_disabled"},410);
  if(url.pathname==="/api/auth/register")return request.method==="POST"?passwordRegister(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/login")return request.method==="POST"?passwordLogin(request,env):methodNotAllowed();
  for(const provider of ["google","github"] as const){if(url.pathname==="/api/auth/"+provider)return request.method==="GET"?oauthStart(request,env,provider):methodNotAllowed();if(url.pathname==="/api/auth/"+provider+"/callback")return request.method==="GET"?oauthCallback(request,env,provider):methodNotAllowed();}
  if(url.pathname==="/api/auth/me")return request.method==="GET"?getUserMe(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/logout")return request.method==="POST"?logoutUser(request,env):methodNotAllowed();
  if(url.pathname==="/api/auth/profile")return request.method==="PATCH"?updateProfile(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/apply")return request.method==="POST"?creatorApply(request,env):methodNotAllowed();
  if(url.pathname==="/api/me/membership")return request.method==="GET"?membershipStatus(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/me")return request.method==="GET"?creatorLiveStatus(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/live/start")return request.method==="POST"?creatorLiveStart(request,env):methodNotAllowed();
  if(url.pathname==="/api/creator/live/end")return request.method==="POST"?creatorLiveEnd(request,env):methodNotAllowed();
  if(url.pathname==="/api/public/creators"){
   if(request.method!=="GET")return methodNotAllowed();
   try{const result=await env.DB.prepare("SELECT c.id,c.handle,c.display_name,c.bio,c.avatar_url,c.verified_at,CASE WHEN EXISTS(SELECT 1 FROM live_rooms r WHERE r.creator_id=c.id AND r.status='live') THEN 1 ELSE 0 END AS is_live FROM creator_profiles c WHERE c.verification_status='verified' ORDER BY is_live DESC,c.verified_at DESC LIMIT 50").all();return json({items:result.results});}catch{return json({error:"database_not_ready"},503);}
  }
  if(url.pathname==="/api/public/live-rooms"){
   if(request.method!=="GET")return methodNotAllowed();
   try{const pending=await env.DB.prepare("SELECT id,provider_room_ref,status FROM live_rooms WHERE status IN ('scheduled','live') AND stream_provider='cloudflare_stream' ORDER BY created_at DESC LIMIT 50").all<{id:string;provider_room_ref:string|null;status:string}>();for(const room of pending.results)await syncRoomStatus(env,room);const result=await env.DB.prepare("SELECT r.id,r.title,r.description,r.aspect_ratio,r.started_at,r.playback_url,c.handle AS creator_handle,c.display_name AS creator_name FROM live_rooms r JOIN creator_profiles c ON c.id=r.creator_id WHERE r.status='live' AND c.verification_status='verified' AND r.playback_url IS NOT NULL AND length(trim(r.playback_url))>0 ORDER BY r.started_at DESC LIMIT 50").all();return json({items:result.results,freeViewing:true,provider:"cloudflare_stream"});}catch{return json({error:"database_not_ready"},503);}
  }
  if(url.pathname==="/api/age-verification/start")return request.method==="POST"?json({error:"age_verification_provider_not_configured",message:"Self-declaration is not accepted as age verification. Access remains restricted until an approved provider is configured."},503):methodNotAllowed();
  if(url.pathname.startsWith("/api/payments/")||url.pathname==="/api/wallet/checkout")return request.method==="POST"?json({error:"payments_disabled",message:"Checkout, coin issuance and membership activation are disabled in this Preview."},503):methodNotAllowed();
  if(url.pathname.startsWith("/api/"))return json({error:"not_found"},404);
  return env.ASSETS.fetch(request);
 }
};
