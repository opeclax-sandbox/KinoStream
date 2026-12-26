export interface AdminAuditStatement {
  bind(...values: unknown[]): AdminAuditStatement;
  all<T = Record<string, unknown>>(): Promise<{results: T[]; success: boolean}>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{success: boolean; meta?: {changes?: number}}>;
}

export interface AdminAuditDatabase {
  prepare(query: string): AdminAuditStatement;
}

export interface Env {
  DB?: AdminAuditDatabase;
  KINOSTREAM_ADMIN_PASSWORD: string;
  KINOSTREAM_SESSION_SECRET: string;
  AI_BOT_API_BASE: string;
  ADMIN_TOKEN: string;
  ADMIN_ALLOWED_ORIGINS?: string;
  EVIDENCE_VERIFIER_URL?: string;
  EVIDENCE_VERIFIER_TOKEN?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
  params?: Record<string, string>;
}

const COOKIE_NAME = "__Host-kinostream_admin";
const SESSION_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function signature(value: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff"},
  });
}

export function sameOrigin(request: Request, allowedOrigins = ""): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  if (origin === new URL(request.url).origin) return true;
  const allowlist = new Set(allowedOrigins.split(",").map((value) => value.trim()).filter(Boolean));
  return allowlist.has(origin);
}

export async function issueSession(env: Env): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify({exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS})));
  const sig = toBase64Url(await signature(payload, env.KINOSTREAM_SESSION_SECRET));
  return payload + "." + sig;
}

export async function hasSession(request: Request, env: Env): Promise<boolean> {
  if (!env.KINOSTREAM_SESSION_SECRET || env.KINOSTREAM_SESSION_SECRET.length < 32) return false;
  const cookie = request.headers.get("cookie") || "";
  const raw = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(COOKIE_NAME + "="))?.slice(COOKIE_NAME.length + 1);
  if (!raw) return false;
  const [payload, supplied, extra] = raw.split(".");
  if (!payload || !supplied || extra) return false;
  try {
    const expected = await signature(payload, env.KINOSTREAM_SESSION_SECRET);
    if (!safeEqual(expected, fromBase64Url(supplied))) return false;
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as {exp?: number};
    return typeof data.exp === "number" && data.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function sessionCookie(value: string, maxAge = SESSION_SECONDS): string {
  return COOKIE_NAME + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + maxAge;
}

export function clearSessionCookie(): string {
  return sessionCookie("", 0);
}

export async function requireSession(context: PagesContext): Promise<Response | null> {
  if (!(await hasSession(context.request, context.env))) return json({error: "unauthorized"}, 401);
  return null;
}

export function validConfig(env: Env): boolean {
  return Boolean(
    env.KINOSTREAM_ADMIN_PASSWORD &&
    env.KINOSTREAM_SESSION_SECRET && env.KINOSTREAM_SESSION_SECRET.length >= 32 &&
    env.ADMIN_TOKEN && env.AI_BOT_API_BASE && /^https:\/\//i.test(env.AI_BOT_API_BASE)
  );
}
