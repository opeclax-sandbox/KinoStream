import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {database} from './worker.test-fixtures';
import test, {type TestContext} from 'node:test';
import worker from './worker';

const origin = 'https://preview.example.test';
const email = 'member@example.test';
const secret = 'local-fixture-secret-with-no-provider-access';
const sessionCookie = '__Host-vitamin_live_session';
const playback = 'https://playback.example.test/live.m3u8';
function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function preview(t: TestContext, options: {migrate?: boolean; stream?: boolean} = {}) {
  const adapter = database(t, {migrate: options.migrate});
  const db = adapter.sqlite;

  // Keep SQL execution real so tests catch broken joins, filters, and migration mismatches.
  const env: Parameters<typeof worker.fetch>[1] = {
    KINOSTREAM_ADMIN_PASSWORD: 'fixture-admin-password',
    KINOSTREAM_SESSION_SECRET: 'separate-admin-fixture-session-secret',
    AI_BOT_API_BASE: 'https://admin-api.example.test',
    ADMIN_TOKEN: 'fixture-admin-token',
    AUTH_SESSION_SECRET: secret,
    RESEND_API_KEY: 'mock-resend-token',
    AUTH_EMAIL_FROM: 'preview@example.test',
    STREAM_ACCOUNT_ID: 'preview-account',
    STREAM_API_TOKEN: options.stream ? 'mock-stream-token' : undefined,
    ASSETS: {fetch: async () => new Response('static asset')},
    DB: adapter,
  };

  function request(path: string, init?: RequestInit) {
    return worker.fetch(new Request(origin + path, init), env);
  }

  function mutate(path: string, body: object, {cookie, method = 'POST', source = origin}: {
    cookie?: string; method?: string; source?: string;
  } = {}) {
    return request(path, {
      method, body: JSON.stringify(body),
      headers: {origin: source, 'content-type': 'application/json', ...(cookie ? {cookie} : {})},
    });
  }

  function seedCreator() {
    db.exec(`
      INSERT INTO app_users(id, role) VALUES('host-user', 'creator');
      INSERT INTO creator_profiles(id, user_id, handle, display_name, verification_status)
        VALUES('host', 'host-user', 'on-air', 'Test Creator', 'verified');
      INSERT INTO age_verifications(id, user_id, provider, status)
        VALUES('age', 'host-user', 'fixture-provider', 'verified');
    `);
    db.prepare("INSERT INTO user_sessions(token_hash, user_id, expires_at) VALUES(?, 'host-user', datetime('now','+1 day'))")
      .run(hash('creator-session'));
    return sessionCookie + '=creator-session';
  }

  return {db, request, mutate, seedCreator};
}

async function expectError(response: Response, status: number, error: string) {
  assert.equal(response.status, status);
  assert.equal((await response.json()).error, error);
}

test('Preview health is ready without Stream credentials or provider calls', async (t) => {
  const provider = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected provider call'));
  const {request} = preview(t);
  const status = await request('/api/platform/status');
  assert.equal(status.status, 200);
  assert.equal(status.headers.get('cache-control'), 'no-store');
  const data = await status.json();
  assert.equal(data.database, 'ready');
  assert.equal(data.tablesReady, data.tablesExpected);
  assert.equal('liveStreaming' in data.capabilities, false);
  assert.equal(data.capabilities.payments, 'disabled');

  const adminSession = await request('/api/session');
  assert.equal(adminSession.status, 200);
  assert.deepEqual(await adminSession.json(), {authenticated: false, configured: true});

  const rooms = await request('/api/public/live-rooms');
  assert.equal(rooms.status, 200);
  assert.deepEqual(await rooms.json(), {items: [], freeViewing: true, provider: 'cloudflare_stream'});
  assert.equal(provider.mock.callCount(), 0);
});

test('Preview distinguishes an incomplete schema from healthy routes and static assets', async (t) => {
  const {request} = preview(t, {migrate: false});
  const status = await request('/api/platform/status');
  assert.equal(status.status, 503);
  assert.equal((await status.json()).database, 'schema_incomplete');
  await expectError(await request('/api/public/live-rooms'), 404, 'not_found');
  await expectError(await request('/api/platform/status', {method: 'POST'}), 405, 'method_not_allowed');
  await expectError(await request('/api/unknown'), 404, 'not_found');
  assert.equal(await (await request('/')).text(), 'static asset');
});

test('admin routes reject a creator app session and malformed source IDs', async (t) => {
  const {request, mutate, seedCreator} = preview(t);
  const cookie = seedCreator();
  const provider = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected admin upstream call'));
  const admin = await request('/api/admin/videos', {headers: {cookie}});
  assert.equal(admin.status, 401);
  await expectError(await mutate('/api/admin/videos/%ZZ/status', {status: 'approved'}, {method: 'PATCH'}), 400, 'invalid_id');
  assert.equal(provider.mock.callCount(), 0);
});

test('Preview keeps age verification, payment, and wallet checkout disabled', async (t) => {
  const {mutate} = preview(t);
  await expectError(await mutate('/api/age-verification/start', {confirmed: true}), 503, 'age_verification_provider_not_configured');
  for (const path of ['/api/payments/checkout', '/api/wallet/checkout']) {
    await expectError(await mutate(path, {}), 503, 'payments_disabled');
  }
});

test('requesting an email OTP sends a six-digit code and stores only its hash', async (t) => {
  const {db, mutate} = preview(t);
  const delivery = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(url), 'https://api.resend.com/emails');
    assert.equal(init?.method, 'POST');
    return Response.json({id: 'mock-message'});
  });

  const response = await mutate('/api/auth/email/start', {email: '  MEMBER@EXAMPLE.TEST  '});
  assert.equal(response.status, 200);
  assert.equal(delivery.mock.callCount(), 1);
  const mail = JSON.parse(String(delivery.mock.calls[0].arguments[1]?.body));
  const code = mail.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(code, 'email should contain a six-digit code');
  assert.deepEqual(mail.to, [email]);

  const result = await response.json();
  assert.equal(result.expiresInSeconds, 600);
  assert.equal(result.code, undefined);
  const row = db.prepare('SELECT email_normalized, code_hash FROM auth_challenges WHERE id=?').get(result.challengeId);
  assert.equal(row?.email_normalized, email);
  assert.equal(row?.code_hash, hash(secret + ':' + result.challengeId + ':' + code));
});

function seedChallenge(db: DatabaseSync, id: string, code: string) {
  db.prepare("INSERT INTO auth_challenges(id,email_normalized,code_hash,request_ip_hash,expires_at) VALUES(?,?,?,'fixture-ip',datetime('now','+10 minutes'))")
    .run(id, email, hash(secret + ':' + id + ':' + code));
}

test('a verified code creates a member session once, and logout revokes it', async (t) => {
  const {db, mutate, request} = preview(t);
  const body = {challengeId: 'new-member', code: '012345'};
  seedChallenge(db, body.challengeId, body.code);

  const response = await mutate('/api/auth/email/verify', body);
  assert.equal(response.status, 200);
  const {user} = await response.json();
  assert.deepEqual(user, {id: user.id, email, role: 'member'});
  const setCookie = response.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /^__Host-vitamin_live_session=[a-f0-9]{64};/);
  for (const attribute of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax']) {
    assert.ok(setCookie.split('; ').includes(attribute), 'missing cookie attribute: ' + attribute);
  }
  const cookie = setCookie.split(';')[0];
  const token = cookie.slice(sessionCookie.length + 1);
  assert.equal(db.prepare('SELECT token_hash FROM user_sessions WHERE user_id=?').get(user.id)?.token_hash, hash(token));
  await expectError(await mutate('/api/auth/email/verify', body), 400, 'challenge_expired_or_invalid');

  const updated = await mutate('/api/auth/profile', {displayName: '  New Name  '}, {method: 'PATCH', cookie});
  assert.equal(updated.status, 200);
  const me = await request('/api/auth/me', {headers: {cookie}});
  assert.deepEqual(await me.json(), {authenticated: true, user: {...user, displayName: 'New Name'}});
  const logout = await mutate('/api/auth/logout', {}, {cookie});
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
  assert.equal((await request('/api/auth/me', {headers: {cookie}})).status, 401);
});

test('a foreign origin cannot use a valid code and the fifth wrong attempt locks it', async (t) => {
  const {db, mutate} = preview(t);
  const body = {challengeId: 'limited', code: '012345'};
  seedChallenge(db, body.challengeId, body.code);
  db.exec("UPDATE auth_challenges SET attempts=4 WHERE id='limited'");
  await expectError(await mutate('/api/auth/email/verify', body, {source: 'https://other.example.test'}), 403, 'forbidden_origin');
  await expectError(await mutate('/api/auth/email/verify', {...body, code: '543210'}), 401, 'invalid_code');
  await expectError(await mutate('/api/auth/email/verify', body), 400, 'challenge_expired_or_invalid');
  assert.equal(db.prepare('SELECT count(*) AS count FROM user_sessions').get()?.count, 0);
});

test('OTP requests respect the per-address cooldown without sending mail', async (t) => {
  const {db, mutate} = preview(t);
  const delivery = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected email'));
  seedChallenge(db, 'recent', '012345');
  await expectError(await mutate('/api/auth/email/start', {email}), 429, 'please_wait_before_retry');
  assert.equal(delivery.mock.callCount(), 0);
});

test('Creator and Live endpoints stay disabled while existing D1 records are retained', async (t) => {
  const {db, request, seedCreator} = preview(t, {stream: true});
  seedCreator();
  db.exec(`
    INSERT INTO live_rooms(id, creator_id, title, status)
      VALUES ('retained-room', 'host', 'Existing room', 'ended');
  `);
  for (const path of ['/api/creator/me', '/api/creator/live/start', '/api/creator/live/end', '/api/public/creators', '/api/public/live-rooms', '/api/public/telegram/live']) {
    const response = await request(path, {method: path.endsWith('/start') || path.endsWith('/end') ? 'POST' : 'GET'});
    assert.equal(response.status, 404, path);
  }
  assert.equal(db.prepare('SELECT count(*) AS count FROM live_rooms').get()?.count, 1);
  assert.equal(db.prepare('SELECT title FROM live_rooms WHERE id=?').get('retained-room')?.title, 'Existing room');
});
