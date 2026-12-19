import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync, type SQLInputValue} from 'node:sqlite';
import test, {type TestContext} from 'node:test';
import worker from './worker';

const origin = 'https://preview.example.test';
const email = 'member@example.test';
const cookieName = '__Host-vitamin_live_session';
const clientIp = '192.0.2.1';
const migrations = ['0001_vitamin_live.sql', '0002_user_auth.sql', '0003_live_playback.sql'].map((file) =>
  readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8'),
);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

type RequestOptions = {
  method?: string;
  body?: unknown;
  rawBody?: string;
  requestOrigin?: string | null;
  cookie?: string;
  ip?: string;
};

function setup(t: TestContext, {migrate = true} = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  if (migrate) for (const migration of migrations) db.exec(migration);

  // Run the real Worker queries and migrations without a Cloudflare deployment.
  const env: Parameters<typeof worker.fetch>[1] = {
    KINOSTREAM_ADMIN_PASSWORD: '',
    KINOSTREAM_SESSION_SECRET: '',
    AI_BOT_API_BASE: '',
    ADMIN_TOKEN: '',
    AUTH_EMAIL_FROM: 'Preview <preview@example.test>',
    AUTH_SESSION_SECRET: 'unit-test-only-session-key'.padEnd(32, '-'),
    RESEND_API_KEY: 'test-mail-key',
    ASSETS: {fetch: async () => assert.fail('Unexpected asset request')},
    DB: {
      prepare(query) {
        const statement = db.prepare(query);
        let args: SQLInputValue[] = [];
        return {
          bind(...values) { args = values as SQLInputValue[]; return this; },
          async first<T>() { return (statement.get(...args) ?? null) as T | null; },
          async all<T>() { return {success: true, results: statement.all(...args) as T[]}; },
          async run() { return {success: true, meta: {changes: Number(statement.run(...args).changes)}}; },
        };
      },
    },
  };

  const mail = t.mock.method(globalThis, 'fetch', async (_url: string, _init: RequestInit) =>
    new Response(null, {status: 202}),
  );
  const request = (path: string, {
    method = 'GET', body, rawBody, requestOrigin = origin, cookie, ip = clientIp,
  }: RequestOptions = {}) => {
    const headers = new Headers({'Content-Type': 'application/json', 'CF-Connecting-IP': ip});
    if (requestOrigin !== null) headers.set('Origin', requestOrigin);
    if (cookie) headers.set('Cookie', cookie);
    return worker.fetch(new Request(origin + path, {
      method, headers, body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    }), env);
  };
  const start = (address = email) => request('/api/auth/email/start', {method: 'POST', body: {email: address}});
  const verify = (challengeId: string, code: string) => request('/api/auth/email/verify', {
    method: 'POST', body: {challengeId, code, role: 'admin'},
  });
  async function issue(address = email) {
    const response = await start(address);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    const result = await response.json();
    assert.equal(result.ok, true);
    assert.equal(result.expiresInSeconds, 600);
    assert.equal(typeof result.challengeId, 'string');
    const [url, init] = mail.mock.calls.at(-1)!.arguments;
    assert.ok(init, 'expected mail request options');
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init.method, 'POST');
    const message = JSON.parse(String(init.body));
    assert.deepEqual(message.to, [address.trim().toLowerCase()]);
    const code = message.text.match(/\b\d{6}\b/)?.[0];
    assert.ok(code, 'the email includes a six digit code');
    assert.deepEqual(Object.keys(result).sort(), ['challengeId', 'expiresInSeconds', 'message', 'ok']);
    return {id: result.challengeId as string, code};
  }
  async function signIn(address = email) {
    const {id, code} = await issue(address);
    const response = await verify(id, code);
    assert.equal(response.status, 200);
    const setCookie = response.headers.get('set-cookie');
    assert.ok(setCookie);
    return {id, code, setCookie, cookie: setCookie.split(';')[0], user: (await response.json()).user};
  }
  return {db, env, mail, request, start, verify, issue, signIn};
}

async function assertError(response: Response, status: number, error: string) {
  assert.equal(response.status, status);
  assert.equal((await response.json()).error, error);
}

test('first verification creates one member, issues an opaque session, and consumes the code', async (t) => {
  const {db, env, signIn, verify, request} = setup(t);
  const {id, code, user, setCookie, cookie} = await signIn('  MEMBER@Example.Test ');
  assert.deepEqual(user, {id: user.id, email, role: 'member'});
  assert.match(setCookie, /^__Host-vitamin_live_session=[a-f0-9]{64};/);
  for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=2592000']) {
    assert.ok(setCookie.split('; ').includes(attribute), `missing ${attribute}`);
  }
  assert.doesNotMatch(setCookie, /;\s*Domain=/i);
  const token = cookie.slice(cookieName.length + 1);
  assert.equal(db.prepare('SELECT token_hash FROM user_sessions').get()?.token_hash, digest(token));
  const challenge = db.prepare('SELECT * FROM auth_challenges WHERE id=?').get(id)!;
  assert.equal(challenge.code_hash, digest(`${env.AUTH_SESSION_SECRET}:${id}:${code}`));
  assert.equal(challenge.request_ip_hash, digest(`${env.AUTH_SESSION_SECRET}:${clientIp}`));
  assert.ok(challenge.consumed_at);
  assert.ok(db.prepare('SELECT email_verified_at FROM app_users').get()?.email_verified_at);
  const wallet = db.prepare('SELECT user_id, status, coin_balance FROM wallet_accounts').get();
  assert.deepEqual({...wallet}, {user_id: user.id, status: 'disabled', coin_balance: 0});

  const me = await request('/api/auth/me', {cookie: `other=1; ${cookie}`});
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), {authenticated: true, user: {...user, displayName: 'member'}});
  await assertError(await verify(id, code), 400, 'challenge_expired_or_invalid');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_sessions').get()?.count, 1);
});

test('concurrent verification of one challenge issues only one session', async (t) => {
  const {db, signIn, issue, verify} = setup(t);
  await signIn();
  db.exec("UPDATE auth_challenges SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')");
  const {id, code} = await issue();

  const responses = await Promise.all([verify(id, code), verify(id, code)]);
  responses.sort((a, b) => a.status - b.status);
  const [accepted, rejected] = responses;
  assert.equal(accepted.status, 200);
  assert.ok(accepted.headers.get('set-cookie'));
  await assertError(rejected, 400, 'challenge_expired_or_invalid');
  assert.equal(rejected.headers.get('set-cookie'), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_sessions').get()?.count, 2);
});

test('repeat sign-in reuses the account, profile, and wallet', async (t) => {
  const {db, signIn, request} = setup(t);
  const first = await signIn();
  const profile = await request('/api/auth/profile', {
    method: 'PATCH', cookie: first.cookie, body: {displayName: '  Returning Member  '},
  });
  assert.equal(profile.status, 200);
  assert.deepEqual(await profile.json(), {ok: true, displayName: 'Returning Member'});
  db.exec("UPDATE auth_challenges SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')");
  const returning = await signIn('MEMBER@example.test');
  assert.equal(returning.user.id, first.user.id);
  assert.notEqual(returning.cookie, first.cookie);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM app_users').get()?.count, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM wallet_accounts').get()?.count, 1);
  const me = await request('/api/auth/me', {cookie: returning.cookie});
  assert.equal((await me.json()).user.displayName, 'Returning Member');
});

test('a new challenge invalidates an unused code for the same email', async (t) => {
  const {db, issue, verify} = setup(t);
  const first = await issue();
  db.exec("UPDATE auth_challenges SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')");
  const second = await issue('MEMBER@example.test');
  assert.notEqual(second.id, first.id);
  await assertError(await verify(first.id, first.code), 400, 'challenge_expired_or_invalid');
  assert.equal((await verify(second.id, second.code)).status, 200);
});

test('the fifth wrong code uses the last attempt and blocks a subsequent correct code', async (t) => {
  const {db, issue, verify} = setup(t);
  const {id, code} = await issue();
  const wrong = code === '000000' ? '000001' : '000000';
  for (let attempt = 1; attempt <= 5; attempt++) {
    await assertError(await verify(id, wrong), 401, 'invalid_code');
    assert.equal(db.prepare('SELECT attempts FROM auth_challenges WHERE id=?').get(id)?.attempts, attempt);
  }
  await assertError(await verify(id, code), 400, 'challenge_expired_or_invalid');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM app_users').get()?.count, 0);
});

test('expired and unknown challenges are rejected without issuing a session', async (t) => {
  const {db, issue, verify} = setup(t);
  const {id, code} = await issue();
  db.exec("UPDATE auth_challenges SET expires_at=datetime('now','-1 second')");
  for (const challengeId of [id, 'unknown']) {
    const response = await verify(challengeId, code);
    await assertError(response, 400, 'challenge_expired_or_invalid');
    assert.equal(response.headers.get('set-cookie'), null);
  }
});

test('OTP start enforces the cooldown and both hourly quotas', async (t) => {
  const {db, env, mail, issue, start} = setup(t);
  await issue();
  await assertError(await start(), 429, 'please_wait_before_retry');
  const seed = db.prepare(`INSERT INTO auth_challenges(id,email_normalized,code_hash,request_ip_hash,expires_at,created_at)
    VALUES(?,?,'unused',?,datetime('now','+8 minutes'),strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes'))`);
  db.exec("UPDATE auth_challenges SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')");
  for (let count = 1; count <= 4; count++) seed.run(`email-${count}`, email, 'another-ip');
  await assertError(await start('MEMBER@example.test'), 429, 'rate_limited');
  const ipHash = digest(`${env.AUTH_SESSION_SECRET}:${clientIp}`);
  for (let count = 1; count <= 14; count++) seed.run(`ip-${count}`, `other-${count}@example.test`, ipHash);
  await assertError(await start('new@example.test'), 429, 'rate_limited');
  assert.equal(mail.mock.callCount(), 1);

  db.exec("UPDATE auth_challenges SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-61 minutes')");
  await issue();
  assert.equal(mail.mock.callCount(), 2);
});

for (const failure of ['provider rejection', 'network failure']) {
  test(`${failure} invalidates the undelivered challenge`, async (t) => {
    const {db, mail, start, verify} = setup(t);
    mail.mock.mockImplementation(async () => {
      if (failure === 'network failure') throw new Error('mail service unreachable');
      return new Response(null, {status: 429});
    });
    const response = await start();
    await assertError(response, 502, 'email_delivery_failed');
    const row = db.prepare('SELECT id, consumed_at FROM auth_challenges').get()!;
    assert.ok(row.consumed_at);
    const [, init] = mail.mock.calls[0].arguments;
    assert.ok(init, 'expected mail request options');
    const code = JSON.parse(String(init.body)).text.match(/\b\d{6}\b/)[0];
    await assertError(await verify(String(row.id), code), 400, 'challenge_expired_or_invalid');
  });
}

test('invalid auth input and missing or foreign origins are rejected before delivery', async (t) => {
  const {db, env, request, mail, start, verify} = setup(t);
  for (const requestOrigin of [null, 'https://other.example.test']) {
    for (const [path, method] of [
      ['/api/auth/email/start', 'POST'], ['/api/auth/email/verify', 'POST'],
      ['/api/auth/logout', 'POST'], ['/api/auth/profile', 'PATCH'], ['/api/creator/apply', 'POST'],
    ]) {
      await assertError(await request(path, {method, requestOrigin}), 403, 'forbidden_origin');
    }
  }
  for (const path of ['/api/auth/email/start', '/api/auth/email/verify']) {
    await assertError(await request(path, {method: 'POST', rawBody: '{'}), 400, 'invalid_json');
    await assertError(await request(path), 405, 'method_not_allowed');
  }
  for (const address of [' ', 'missing-domain', 'two@@example.test', 'a'.repeat(255) + '@example.test']) {
    await assertError(await start(address), 400, 'invalid_email');
  }
  for (const code of ['12345', '1234567', '12345x']) {
    await assertError(await verify('challenge', code), 400, 'invalid_code');
  }

  const original = {...env};
  for (const missing of ['RESEND_API_KEY', 'AUTH_EMAIL_FROM', 'AUTH_SESSION_SECRET'] as const) {
    env[missing] = undefined;
    const status = await request('/api/auth/status');
    assert.equal(status.status, 503);
    assert.equal((await status.json()).configured, false);
    await assertError(await start(), 503, 'email_auth_not_configured');
    env[missing] = original[missing];
  }
  env.AUTH_SESSION_SECRET = 'a'.repeat(31);
  await assertError(await start(), 503, 'email_auth_not_configured');
  await assertError(await verify('unused', '012345'), 503, 'auth_not_configured');
  env.AUTH_SESSION_SECRET = 'a'.repeat(32);
  const configured = await request('/api/auth/status');
  assert.equal(configured.status, 200);
  assert.equal((await configured.json()).configured, true);
  assert.equal(mail.mock.callCount(), 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM auth_challenges').get()?.count, 0);
});

test('logout revokes only the current session and clears its cookie', async (t) => {
  const {db, signIn, request} = setup(t);
  const first = await signIn();
  db.exec("UPDATE auth_challenges SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes')");
  const second = await signIn();
  const response = await request('/api/auth/logout', {method: 'POST', cookie: first.cookie});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie') ?? '', /^__Host-vitamin_live_session=;.*Max-Age=0$/);
  assert.ok(db.prepare('SELECT revoked_at FROM user_sessions WHERE token_hash=?')
    .get(digest(first.cookie.split('=')[1]))?.revoked_at);
  for (const cookie of [first.cookie, undefined, '__Host-kinostream_admin=test-cookie']) {
    const me = await request('/api/auth/me', {cookie});
    assert.equal(me.status, 401);
    assert.deepEqual(await me.json(), {authenticated: false});
  }
  assert.equal((await request('/api/auth/me', {cookie: second.cookie})).status, 200);
  db.exec("UPDATE user_sessions SET expires_at=datetime('now','-1 second')");
  assert.equal((await request('/api/auth/me', {cookie: second.cookie})).status, 401);
});

test('account endpoints enforce profile limits, membership isolation, and creator restrictions', async (t) => {
  const {db, signIn, request} = setup(t);
  const {cookie, user} = await signIn();
  for (const [path, method] of [
    ['/api/auth/profile', 'PATCH'], ['/api/me/membership', 'GET'], ['/api/creator/apply', 'POST'],
  ]) {
    await assertError(await request(path, {method}), 401, 'unauthorized');
  }
  for (const displayName of ['  x  ', 'x'.repeat(65), 12]) {
    await assertError(await request('/api/auth/profile', {method: 'PATCH', cookie, body: {displayName}}), 400, 'invalid_display_name');
  }
  for (const displayName of ['xy', 'x'.repeat(64)]) {
    const profile = await request('/api/auth/profile', {method: 'PATCH', cookie, body: {displayName: ` ${displayName} `}});
    assert.equal(profile.status, 200);
    assert.deepEqual(await profile.json(), {ok: true, displayName});
  }
  db.exec("INSERT INTO app_users(id) VALUES ('another-member')");
  db.prepare("INSERT INTO memberships(id,user_id,tier,status) VALUES ('own',?,'vip','active'),('other','another-member','premium','active')")
    .run(user.id);
  const membership = await request('/api/me/membership', {cookie});
  assert.equal(membership.status, 200);
  assert.deepEqual(await membership.json(), {
    items: [{tier: 'vip', status: 'active', starts_at: null, ends_at: null}], purchasesEnabled: false,
  });

  const apply = () => request('/api/creator/apply', {method: 'POST', cookie});
  await assertError(await apply(), 403, 'verified_age_required');
  db.prepare("INSERT INTO age_verifications(id,user_id,provider,status,expires_at) VALUES ('age',?,'fixture','verified',datetime('now','-1 day'))").run(user.id);
  await assertError(await apply(), 403, 'verified_age_required');
  db.exec("UPDATE age_verifications SET expires_at=datetime('now','+1 day')");
  await assertError(await apply(), 503, 'creator_application_not_open');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM creator_profiles').get()?.count, 0);
});

test('platform status distinguishes a partial schema from a ready database', async (t) => {
  const {db, request} = setup(t, {migrate: false});
  db.exec(migrations[0]);
  const partial = await request('/api/platform/status');
  assert.equal(partial.status, 503);
  assert.equal((await partial.json()).database, 'schema_incomplete');
  db.exec(migrations[1]);
  const complete = await request('/api/platform/status');
  assert.equal(complete.status, 200);
  const status = await complete.json();
  assert.equal(status.database, 'ready');
  assert.equal(status.tablesReady, status.tablesExpected);
  assert.equal(status.capabilities.payments, 'disabled');
});

test('public directories only return verified creators and their live rooms', async (t) => {
  const {db, request} = setup(t);
  db.exec(`
    INSERT INTO app_users(id) VALUES ('u1'), ('u2');
    INSERT INTO creator_profiles(id,user_id,handle,display_name,verification_status)
      VALUES ('c1','u1','approved','Approved','verified'), ('c2','u2','pending','Pending','pending');
    INSERT INTO live_rooms(id,creator_id,title,status,provider_room_ref,playback_url)
      VALUES ('live','c1','On Air','live','internal-ref','https://playback.example.test/live.m3u8'),
             ('ended','c1','Ended','ended',NULL,'https://playback.example.test/ended.m3u8'),
             ('pending-live','c2','Unverified','live',NULL,'https://playback.example.test/pending.m3u8'),
             ('no-playback','c1','No playback','live',NULL,NULL);
  `);
  const creators = await request('/api/public/creators');
  assert.equal(creators.status, 200);
  assert.deepEqual((await creators.json()).items.map((item: {handle: string}) => item.handle), ['approved']);
  const rooms = await request('/api/public/live-rooms');
  assert.equal(rooms.status, 200);
  assert.deepEqual((await rooms.json()).items, [{
    id: 'live', title: 'On Air', description: '', aspect_ratio: '9:16',
    started_at: null, playback_url: 'https://playback.example.test/live.m3u8',
    creator_handle: 'approved', creator_name: 'Approved',
  }]);
});

test('disabled features fail closed and API requests never fall through to assets', async (t) => {
  const {db, env, request} = setup(t, {migrate: false});
  await assertError(await request('/api/age-verification/start', {method: 'POST'}), 503, 'age_verification_provider_not_configured');
  for (const path of ['/api/payments/intent', '/api/wallet/checkout']) {
    await assertError(await request(path, {method: 'POST'}), 503, 'payments_disabled');
    await assertError(await request(path), 405, 'method_not_allowed');
  }
  await assertError(await request('/api/unknown'), 404, 'not_found');
  await assertError(await request('/api/public/creators'), 503, 'database_not_ready');
  await assertError(await request('/api/public/live-rooms'), 503, 'database_not_ready');
  const assetFetch = t.mock.method(env.ASSETS, 'fetch', async (_request: Request) => new Response('asset'));
  assert.equal(await (await request('/auth.html')).text(), 'asset');
  assert.equal(assetFetch.mock.callCount(), 1);
  assert.equal(new URL(assetFetch.mock.calls[0].arguments[0].url).pathname, '/auth.html');
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table'").get()?.count, 0);
});

test('the migration enforces wallet ledger immutability and webhook deduplication', (t) => {
  const {db} = setup(t);
  db.exec(`
    INSERT INTO app_users(id) VALUES ('member');
    INSERT INTO wallet_ledger(id,user_id,entry_type,amount,balance_after,reference_type,reference_id,idempotency_key)
      VALUES ('entry','member','credit',10,10,'test','ref','once');
    INSERT INTO payment_webhook_events(id,provider,provider_event_id,payload_hash) VALUES ('e1','test','evt','hash');
  `);
  assert.throws(() => db.exec("UPDATE wallet_ledger SET amount=11 WHERE id='entry'"), /wallet_ledger_is_immutable/);
  assert.throws(() => db.exec("DELETE FROM wallet_ledger WHERE id='entry'"), /wallet_ledger_is_immutable/);
  assert.equal(db.prepare("SELECT amount FROM wallet_ledger WHERE id='entry'").get()?.amount, 10);
  assert.throws(() => db.exec(
    "INSERT INTO payment_webhook_events(id,provider,provider_event_id,payload_hash) VALUES ('e2','test','evt','hash')",
  ), /UNIQUE constraint failed/);
});

const room = {id: 'existing-room', provider_room_ref: 'provider-input', playback_url: null};
const liveFixtureEnv = {
  AUTH_SESSION_SECRET: 'local-test-secret-with-no-provider-access',
  RESEND_API_KEY: 'test-key',
  AUTH_EMAIL_FROM: 'local@example.test',
  STREAM_API_TOKEN: 'test-stream-token',
  STREAM_ACCOUNT_ID: 'test-account',
  DB: {
    prepare(query: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async first() {
              if (query.includes('FROM user_sessions')) return {id: 'member', email_normalized: 'member@example.test', display_name: 'Member', role: 'member'};
              if (query.includes('FROM creator_profiles')) return {id: 'creator', handle: 'creator', verification_status: 'verified'};
              if (query.includes('FROM age_verifications')) return {ok: 1};
              if (query.includes('FROM live_rooms WHERE id=? AND creator_id=?')) {
                assert.equal(values[1], 'creator');
                return values[0] === room.id ? room : null;
              }
              assert.fail('Unexpected database query: ' + query);
            },
          };
        },
      };
    },
  },
} as unknown as Parameters<typeof worker.fetch>[1];

function requestWithLiveFixture(path: string, body?: string, method = 'POST') {
  return worker.fetch(new Request(origin + path, {
    method,
    headers: {origin, cookie: '__Host-vitamin_live_session=fixture', 'content-type': 'application/json'},
    body,
  }), liveFixtureEnv);
}

for (const [path, fieldError, method] of [
  ['/api/auth/email/start', 'invalid_email', 'POST'],
  ['/api/auth/email/verify', 'invalid_code', 'POST'],
  ['/api/auth/profile', 'invalid_display_name', 'PATCH'],
  ['/api/creator/live/start', 'invalid_live_details', 'POST'],
  ['/api/creator/live/end', 'invalid_room_id', 'POST'],
]) {
  test(path + ' rejects malformed and non-object JSON and retains field validation', async () => {
    for (const body of ['null', 'false', '1', '"string"', '[]', '{']) {
      const response = await requestWithLiveFixture(path, body, method);
      assert.equal(response.status, 400, body);
      assert.deepEqual(await response.json(), {error: 'invalid_json'});
    }
    const response = await requestWithLiveFixture(path, '{}', method);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {error: fieldError});
  });
}

test('retrieving credentials reads only the existing creator room and never creates an input', async (t) => {
  const provider = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.match(String(url), /\/live_inputs\/provider-input$/);
    assert.equal(init?.method, 'GET');
    return Response.json({success: true, result: {rtmps: {url: 'rtmps://ingest.example.test', streamKey: 'test-stream-key'}}});
  });
  const response = await requestWithLiveFixture('/api/creator/live/start', JSON.stringify({roomId: room.id}));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.roomId, room.id);
  assert.equal(data.ingest.streamKey, 'test-stream-key');
  const stale = await requestWithLiveFixture('/api/creator/live/start', JSON.stringify({roomId: 'stale-room'}));
  assert.equal(stale.status, 404);
  assert.equal(provider.mock.callCount(), 1);
});

test('the account endpoint returns the current member and rejects a missing session', async () => {
  const signedIn = await requestWithLiveFixture('/api/auth/me', undefined, 'GET');
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await signedIn.json(), {authenticated: true, user: {id: 'member', email: 'member@example.test', displayName: 'Member', role: 'member'}});
  const signedOut = await worker.fetch(new Request(origin + '/api/auth/me'), liveFixtureEnv);
  assert.equal(signedOut.status, 401);
  assert.deepEqual(await signedOut.json(), {authenticated: false});
});

test('email OTP start rejects out of range random draws and sends six digits', async (t) => {
  const draws = [1_000_000, 0xffff_ffff, 7];
  const random = t.mock.method(crypto, 'getRandomValues', (buffer: Uint32Array) => {
    const draw = draws.shift();
    if (draw === undefined) assert.fail('Unexpected random draw');
    buffer[0] = draw;
    return buffer;
  });
  let emailText: string | undefined;
  t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    emailText = JSON.parse(String(init?.body)).text;
    return Response.json({id: 'test-email'});
  });
  const statement = {
    bind: () => statement,
    first: async () => null,
    all: async () => ({success: true, results: []}),
    run: async () => ({success: true}),
  };
  const response = await worker.fetch(new Request(origin + '/api/auth/email/start', {
    method: 'POST',
    headers: {origin, 'content-type': 'application/json'},
    body: JSON.stringify({email: 'member@example.test'}),
  }), {
    ...liveFixtureEnv,
    DB: {prepare: () => statement},
  });
  assert.equal(response.status, 200);
  assert.equal(random.mock.callCount(), 3);
  assert.match(emailText ?? '', /\b000007\b/);
});
