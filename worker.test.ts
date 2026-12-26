import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {database} from './worker.test-fixtures';
import test, {type TestContext} from 'node:test';
import worker from './worker';
import {probeMediaUrl} from './functions/_lib/mediaProbe';
import {issueSession} from './functions/_lib/session';

const origin = 'https://preview.example.test';
const email = 'member@example.test';
const cookieName = '__Host-vitamin_live_session';
const clientIp = '192.0.2.1';
const migrations = ['0001_vod_member_core.sql', '0002_user_auth.sql', '0003_telegram_video_source.sql', '0005_admin_review_audit.sql'].map((file) =>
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
  const adapter = database(t, {migrate});
  const db = adapter.sqlite;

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
    DB: adapter,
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
      ['/api/auth/logout', 'POST'], ['/api/auth/profile', 'PATCH'],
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
    ['/api/auth/profile', 'PATCH'], ['/api/me/membership', 'GET'],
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

test('disabled features fail closed and API requests never fall through to assets', async (t) => {
  const {db, env, request} = setup(t, {migrate: false});
  await assertError(await request('/api/age-verification/start', {method: 'POST'}), 503, 'age_verification_provider_not_configured');
  for (const path of ['/api/payments/intent', '/api/wallet/checkout']) {
    await assertError(await request(path, {method: 'POST'}), 503, 'payments_disabled');
    await assertError(await request(path), 405, 'method_not_allowed');
  }
  await assertError(await request('/api/unknown'), 404, 'not_found');
  await assertError(await request('/api/public/creators'), 404, 'not_found');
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

test('the account endpoint returns the current member and rejects a missing session', async (t) => {
  const {db, request, signIn} = setup(t);
  const {cookie} = await signIn();
  const signedIn = await request('/api/auth/me', {cookie});
  assert.equal(signedIn.status, 200);
  const account = db.prepare('SELECT id,email_normalized,display_name,role FROM app_users').get();
  assert.deepEqual(await signedIn.json(), {authenticated: true, user: {id: account?.id, email: account?.email_normalized, displayName: account?.display_name, role: account?.role}});
  const signedOut = await request('/api/auth/me');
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
  const env = fixtures(t);
  const response = await worker.fetch(new Request(origin + '/api/auth/email/start', {
    method: 'POST',
    headers: {origin, 'content-type': 'application/json'},
    body: JSON.stringify({email: 'member@example.test'}),
  }), env);
  assert.equal(response.status, 200);
  assert.equal(random.mock.callCount(), 3);
  assert.match(emailText ?? '', /\b000007\b/);
});

function fixtures(t: TestContext): Parameters<typeof worker.fetch>[1] & {DB: ReturnType<typeof database>} {
  return {...config, DB: database(t)};
}

const verifiedCatalogEvidence = {
  rights_status: 'approved',
  publication_status: 'published',
  safety_classification: 'SAFE',
  safety_status: 'SAFE',
  distribution_rights_verified: true,
  age_verified: true,
  consent_verified: true,
  distribution_evidence_ref: 'https://evidence.example.test/license.pdf',
  age_evidence_ref: 'https://evidence.example.test/age.pdf',
  consent_evidence_ref: 'https://evidence.example.test/consent.pdf',
  verification_method: 'server_evidence_verifier',
  verification_attestation_id: 'attestation:approved',
  valid_until: '2099-12-31T23:59:59.000Z',
};

test('HXX catalog adapter exposes only playable MP4/HLS cards and converts approved player descriptors', async (t) => {
  const env = {...fixtures(t), HXX_VIDEO_API_BASE: 'https://hxx-api.example.test'};
  const upstream = t.mock.method(globalThis, 'fetch', async (input: URL | RequestInfo, options: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.HXX_VIDEO_API_BASE);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(new Headers(options.headers).get('authorization'), null);
    if (url.pathname === '/api/videos') {
      assert.equal(url.searchParams.get('page'), '1');
      assert.equal(url.searchParams.get('limit'), '100');
      return Response.json({items: [
        {id: 'hxx-hls-1', title: 'Licensed HLS', publication_status: 'published', rights_status: 'approved_stream', performer_age_verified: true, performer_consent_verified: true, rights_holder: 'Verified rights holder', license_reference: 'LIC-001', rights_evidence_url: 'https://evidence.example.test/rights.pdf', safety_status: 'SAFE', playback_available: true, playback_type: 'hls', poster_url: 'https://img.example.test/hls.jpg'},
        {id: 'hxx-mp4-1', title: 'Licensed MP4', publication_status: 'published', rights_status: 'approved_stream', performer_age_verified: true, performer_consent_verified: true, rights_holder: 'Verified rights holder', license_reference: 'LIC-002', rights_evidence_url: 'https://evidence.example.test/rights-2.pdf', safety_status: 'SAFE', playback_available: true, playback_type: 'mp4', poster_url: 'https://img.example.test/mp4.jpg'},
        {id: 'hxx-iframe-1', title: 'Iframe not supported in native player', publication_status: 'published', rights_status: 'approved_stream', playback_available: true, playback_type: 'iframe'},
        {id: 'hxx-no-poster-1', title: 'No real cover', publication_status: 'published', rights_status: 'approved_stream', playback_available: true, playback_type: 'hls'},
        {id: 'hxx-blocked-1', title: 'Blocked source', playback_available: false, playback_type: 'hls'},
      ], has_more: false});
    }
    assert.equal(url.pathname, '/api/videos/hxx-hls-1/playback');
    return Response.json({video_id: 'hxx-hls-1', player: {
      kind: 'hls', url: 'https://media.example.test/licensed/master.m3u8',
      mime_type: 'application/vnd.apple.mpegurl', provider_host: 'media.example.test',
    }});
  });
  const request = (path: string) => worker.fetch(new Request(origin + path), env);

  const catalog = await request('/api/video-catalog?limit=100&offset=0');
  assert.equal(catalog.status, 200);
  const payload = await catalog.json() as {items: Array<{id: string; thumbnail_url: string | null}>; has_more: boolean};
  assert.deepEqual(payload.items.map(item => item.id), ['hxx-hls-1', 'hxx-mp4-1']);
  assert.equal(payload.items[0].thumbnail_url, 'https://img.example.test/hls.jpg');
  assert.equal(payload.has_more, false);

  const playback = await request('/api/video-sources/hxx-hls-1/playback');
  assert.equal(playback.status, 200);
  assert.deepEqual(await playback.json(), {
    video_id: 'hxx-hls-1',
    stream_url: 'https://media.example.test/licensed/master.m3u8',
    sources: [{url: 'https://media.example.test/licensed/master.m3u8', type: 'application/vnd.apple.mpegurl', label: 'HLS'}],
  });
  assert.equal(upstream.mock.callCount(), 2);
});

test('HXX sparse catalog pages keep pagination alive when poster filtering removes a full page', async (t) => {
  const env = {...fixtures(t), HXX_VIDEO_API_BASE: 'https://hxx-api.example.test'};
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: URL | RequestInfo) => {
    const url = new URL(String(input));
    calls.push(url.searchParams.get('page') || '');
    if (url.pathname !== '/api/videos') return Response.json({error: 'unexpected_path'}, {status: 404});
    if (url.searchParams.get('page') === '1') {
      return Response.json({
        items: [{id: 'filtered-without-poster', title: 'No poster', playback_available: true, playback_type: 'hls'}],
        has_more: true,
      });
    }
    return Response.json({
      items: [{id: 'later-valid-video', title: 'Later page video', ...verifiedCatalogEvidence, playback_available: true, playback_type: 'mp4', poster_url: 'https://img.example.test/later.jpg'}],
      has_more: false,
    });
  });

  const first = await worker.fetch(new Request(origin + '/api/video-catalog?limit=100&offset=0'), env);
  assert.equal(first.status, 200);
  const firstPayload = await first.json() as {items: unknown[]; total: number; has_more: boolean};
  assert.equal(firstPayload.items.length, 0);
  assert.equal(firstPayload.has_more, true);
  assert.ok(firstPayload.total > 100);

  const second = await worker.fetch(new Request(origin + '/api/video-catalog?limit=100&offset=100'), env);
  assert.equal(second.status, 200);
  const secondPayload = await second.json() as {items: Array<{id: string}>; has_more: boolean};
  assert.deepEqual(secondPayload.items.map((item) => item.id), ['later-valid-video']);
  assert.equal(secondPayload.has_more, false);
  assert.deepEqual(calls, ['1', '2']);
});

test('public catalog exposes only approved cards with a verified playable source', async (t) => {
  const env = fixtures(t);
  const upstream = t.mock.method(globalThis, 'fetch', async (input: URL | RequestInfo, options: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.AI_BOT_API_BASE);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(new Headers(options.headers).get('user-agent'), 'KinoStream-Worker/1.0');
    assert.equal(new Headers(options.headers).get('authorization'), null);
    if (url.pathname === '/api/video-catalog') {
      assert.equal(url.searchParams.get('limit'), '200');
      assert.equal(url.searchParams.get('offset'), '0');
      return Response.json({items: [
        {id: 'approved-1', title: 'Approved video', status: 'approved', ...verifiedCatalogEvidence, playback_available: true, thumbnail_url: 'https://img.example.test/approved.jpg'},
        {id: 'approved-without-rights', title: 'Approved but no rights evidence', status: 'approved', playback_available: true, publication_status: 'published', age_verified: true, consent_verified: true, safety_status: 'SAFE', thumbnail_url: 'https://img.example.test/no-rights.jpg'},
        {id: 'approved-without-safety', title: 'Approved but no safety review', status: 'approved', ...verifiedCatalogEvidence, safety_status: undefined, safety_classification: undefined, playback_available: true, thumbnail_url: 'https://img.example.test/no-safety.jpg'},
        {id: 'pending-1', title: 'Pending video', status: 'pending_review', thumbnail_url: 'https://img.example.test/pending.jpg'},
        {id: 'rejected-1', title: 'Rejected video', status: 'rejected'},
        {id: 'live-title-1', title: 'Live stream test', status: 'approved', thumbnail_url: 'https://img.example.test/live.jpg'},
        {id: 'live-type-1', title: 'Streaming room', status: 'approved', stream_type: 'live_stream'},
        {id: 'missing-playback-1', title: 'Approved without playback URL', status: 'approved', thumbnail_url: 'https://img.example.test/no-playback.jpg'},
        {id: 'missing-poster-1', title: 'Approved without poster', status: 'approved'},
        {id: 'invalid-poster-1', title: 'Approved with invalid poster', status: 'approved', thumbnail_url: 'javascript:alert(1)'},
      ], total: 1, limit: 200, offset: 0, has_more: false});
    }
    if (url.pathname === '/api/video-sources/missing-source/playback') return Response.json({message: 'source unavailable'});
    assert.equal(url.pathname, '/api/video-sources/approved-1/playback');
    return Response.json({stream_url: 'https://media.example.test/approved.m3u8'});
  });
  const request = (path: string, options?: RequestInit) => worker.fetch(new Request(origin + path, options), env);

  const catalog = await request('/api/video-catalog');
  assert.equal(catalog.status, 200);
  assert.equal(catalog.headers.get('cache-control'), 'no-store');
  const payload = await catalog.json() as {items: Array<{id: string; thumbnail_url: string | null}>; total: number; has_more: boolean};
  assert.equal(payload.total, 1);
  assert.equal(payload.has_more, false);
  assert.deepEqual(payload.items.map(({id}) => id), ['approved-1']);
  assert.equal(payload.items[0].thumbnail_url, 'https://img.example.test/approved.jpg');

  const playback = await request('/api/video-sources/approved-1/playback');
  assert.equal(playback.status, 200);
  assert.deepEqual(await playback.json(), {stream_url: 'https://media.example.test/approved.m3u8'});

  const missingPlayback = await request('/api/video-sources/missing-source/playback');
  assert.equal(missingPlayback.status, 502);
  assert.deepEqual(await missingPlayback.json(), {
    error: 'playback_source_missing',
    message: 'No valid HTTPS playback URL was returned by the upstream provider.',
  });
  assert.equal(upstream.mock.callCount(), 3);

  assert.equal((await request('/api/video-sources/%2E%2E%2Fsecret/playback')).status, 400);
  assert.equal((await request('/api/video-catalog', {method: 'POST'})).status, 405);
  assert.equal(upstream.mock.callCount(), 3);
});

test('public VOD catalog accepts a persisted manual admin attestation with audit metadata', async (t) => {
  const env = fixtures(t);
  const reviewedAt = new Date().toISOString();
  t.mock.method(globalThis, 'fetch', async () => Response.json({items: [{
    id: 'manual-approved-1',
    title: 'Manually reviewed VOD',
    status: 'approved',
    rights_status: 'approved',
    publication_status: 'published',
    distribution_rights_verified: true,
    age_verified: true,
    consent_verified: true,
    distribution_evidence_ref: 'https://evidence.example.test/distribution.pdf',
    rights_evidence_url: 'https://evidence.example.test/distribution.pdf',
    rights_holder: 'Verified rights holder',
    license_reference: 'LIC-TEST-001',
    age_evidence_ref: 'https://evidence.example.test/age.pdf',
    consent_evidence_ref: 'https://evidence.example.test/consent.pdf',
    valid_until: '2099-12-31T23:59:59.000Z',
    safety_status: 'ADMIN_REVIEWED_SAFE',
    verification_method: 'manual_admin_attestation',
    verification_attestation_id: 'audit-manual-1',
    manual_attestation: {
      distribution_rights: true, adult_age: true, informed_consent: true, content_safety: true,
      method: 'manual_admin_attestation', reviewer_id: 'kinostream-admin',
      reviewed_at: reviewedAt, audit_id: 'audit-manual-1',
    },
    stream_url: 'https://videodelivery.net/abcdef0123456789abcdef0123456789/manifest/video.m3u8',
    playback_available: true,
    thumbnail_url: 'https://img.example.test/manual-approved.jpg',
  }]}));
  const response = await worker.fetch(new Request(origin + '/api/video-catalog'), env);
  assert.equal(response.status, 200);
  const payload = await response.json() as {items: Array<{id: string; thumbnail_url: string}>};
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].id, 'manual-approved-1');
  assert.equal(payload.items[0].thumbnail_url, 'https://img.example.test/manual-approved.jpg');
});

test('public catalog filters Live records while playback authorization is enforced upstream', async (t) => {
  const env = fixtures(t);
  const liveSource = {
    id: 'manual-live-1', title: 'Live stream test', description: 'not a VOD',
    provider: 'kinostream', status: 'approved', playback_available: true, stream_type: 'live_stream',
    stream_url: 'https://media.example.test/live-bvc/stream.m3u8',
    thumbnail_url: 'https://img.example.test/live-poster.jpg',
  };
  let playbackRequests = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/video-catalog') return Response.json({items: [liveSource], total: 1, has_more: false});
    if (url.pathname.endsWith('/playback')) {
      playbackRequests++;
      return Response.json({error: 'playback_not_authorized'}, {status: 423});
    }
    return Response.json({items: []});
  });

  const catalog = await worker.fetch(new Request(origin + '/api/video-catalog'), env);
  assert.equal(catalog.status, 200);
  assert.deepEqual((await catalog.json() as {items: unknown[]}).items, []);

  const playback = await worker.fetch(new Request(origin + '/api/video-sources/manual-live-1/playback'), env);
  assert.equal(playback.status, 423);
  assert.deepEqual(await playback.json(), {error: 'playback_not_authorized'});
  assert.equal(playbackRequests, 1);
});

test('playback rejects malformed HTTPS URLs and URLs containing embedded credentials', async (t) => {
  for (const streamUrl of ['https://', 'https://user:password@media.example.test/video.m3u8', 'javascript:alert(1)']) {
    const env = fixtures(t);
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/admin/video-sources') return Response.json({items: [
        {id: 'approved-1', title: 'Approved video', status: 'approved', ...verifiedCatalogEvidence},
      ]});
      return Response.json({stream_url: streamUrl});
    });
    const response = await worker.fetch(new Request(origin + '/api/video-sources/approved-1/playback'), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {error: 'playback_source_missing', message: 'No valid HTTPS playback URL was returned by the upstream provider.'});
    t.mock.reset();
  }
});

test('playback accepts verified source lists without a primary URL and filters unsafe backups', async (t) => {
  const env = fixtures(t);
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/admin/video-sources') return Response.json({items: [
      {id: 'approved-1', title: 'Approved video', status: 'approved', ...verifiedCatalogEvidence},
    ]});
    return Response.json({sources: [
      {url: 'https://backup.example.test/first.m3u8', type: 'application/vnd.apple.mpegurl', label: 'Backup 1'},
      {url: 'http://unsafe.example.test/video.mp4', label: 'Insecure'},
      {url: 'https://user:secret@unsafe.example.test/video.mp4', label: 'Credentials'},
      {url: 'https://backup.example.test/first.m3u8', label: 'Duplicate'},
      {url: 'https://backup.example.test/second.mp4', label: 'Backup 2'},
      {url: 'not-a-url'},
    ]});
  });
  const response = await worker.fetch(new Request(origin + '/api/video-sources/approved-1/playback'), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {sources: [
    {url: 'https://backup.example.test/first.m3u8', type: 'application/vnd.apple.mpegurl', label: 'Backup 1'},
    {url: 'https://backup.example.test/second.mp4', label: 'Backup 2'},
  ]});
});

test('playback rejects a response with no safe primary or backup source', async (t) => {
  const env = fixtures(t);
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/admin/video-sources') return Response.json({items: [
      {id: 'approved-1', title: 'Approved video', status: 'approved', ...verifiedCatalogEvidence},
    ]});
    return Response.json({stream_url: 'javascript:alert(1)', sources: [
      {url: 'http://unsafe.example.test/video.mp4'},
      {url: 'https://user:secret@unsafe.example.test/video.mp4'},
    ]});
  });
  const response = await worker.fetch(new Request(origin + '/api/video-sources/approved-1/playback'), env);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {error: 'playback_source_missing', message: 'No valid HTTPS playback URL was returned by the upstream provider.'});
});

test('playback forwards the backend authorization rejection for a pending source', async (t) => {
  const env = fixtures(t);
  let playbackCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/playback')) {
      playbackCalls++;
      return Response.json({error: 'playback_not_authorized'}, {status: 423});
    }
    return Response.json({items: []});
  });
  const response = await worker.fetch(new Request(origin + '/api/video-sources/pending-1/playback'), env);
  assert.equal(response.status, 423);
  assert.deepEqual(await response.json(), {error: 'playback_not_authorized'});
  assert.equal(playbackCalls, 1);
});

test('public catalog forwards bounded page offsets without duplicating videos', async (t) => {
  const env = fixtures(t);
  const pages = [
    Array.from({length: 200}, (_, index) => ({id: 'video-' + index, title: 'Video ' + index, status: 'approved', ...verifiedCatalogEvidence, playback_available: true, thumbnail_url: 'https://img.example.test/video-' + index + '.jpg'})),
    Array.from({length: 200}, (_, index) => ({id: 'video-' + (200 + index), title: 'Video ' + (200 + index), status: 'approved', ...verifiedCatalogEvidence, playback_available: true, thumbnail_url: 'https://img.example.test/video-' + (200 + index) + '.jpg'})),
    Array.from({length: 160}, (_, index) => ({id: 'video-' + (400 + index), title: 'Video ' + (400 + index), status: 'approved', ...verifiedCatalogEvidence, playback_available: true, thumbnail_url: 'https://img.example.test/video-' + (400 + index) + '.jpg'})),
  ];
  const offsets: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 200);
    offsets.push(String(offset));
    const page = pages[offset / 200] || [];
    return Response.json({items: page.slice(0, limit), total: 560, limit, offset, has_more: offset + page.length < 560});
  });
  const first = await worker.fetch(new Request(origin + '/api/video-catalog?limit=200&offset=0'), env);
  const second = await worker.fetch(new Request(origin + '/api/video-catalog?limit=200&offset=200'), env);
  const third = await worker.fetch(new Request(origin + '/api/video-catalog?limit=200&offset=400'), env);
  const results = await Promise.all([first.json(), second.json(), third.json()]) as Array<{items: Array<{id:string}>; total:number; has_more:boolean}>;
  const all = results.flatMap(page => page.items);
  assert.equal(results[0].total, 560);
  assert.equal(results[0].has_more, true);
  assert.equal(results[2].has_more, false);
  assert.equal(all.length, 560);
  assert.equal(new Set(all.map(item => item.id)).size, 560);
  assert.deepEqual(offsets, ['0', '200', '400']);
});

test('public catalog proxy degrades to 503 when the upstream base is not configured', async (t) => {
  const env = {...fixtures(t), AI_BOT_API_BASE: ''};
  const upstream = t.mock.method(globalThis, 'fetch', async () => assert.fail('upstream must not be called'));
  const response = await worker.fetch(new Request(origin + '/api/video-catalog'), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {error: 'catalog_upstream_not_configured'});
  assert.equal(upstream.mock.callCount(), 0);
});

test('admin Stream status endpoint validates UID and requires Stream configuration', async (t) => {
  const env = fixtures(t);
  const token = await issueSession(env);
  const cookie = '__Host-kinostream_admin=' + token;
  const malformed = await worker.fetch(new Request(origin + '/api/admin/stream/not-a-uid/status', {
    headers: {Cookie: cookie},
  }), env);
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), {error: 'invalid_stream_uid'});

  const missingConfig = await worker.fetch(new Request(origin + '/api/admin/stream/abcdef0123456789abcdef0123456789/status', {
    headers: {Cookie: cookie},
  }), env);
  assert.equal(missingConfig.status, 503);
  assert.deepEqual(await missingConfig.json(), {error: 'stream_provider_not_configured'});
});

const adminPath = '/api/admin/video-sources';
const config = {
  KINOSTREAM_ADMIN_PASSWORD: 'fixture-only-password',
  KINOSTREAM_SESSION_SECRET: 'fixture-only-session-secret-with-32-characters',
  AI_BOT_API_BASE: 'https://catalog.example.test',
  ADMIN_TOKEN: 'fixture-only-upstream-token',
  AUTH_SESSION_SECRET: 'fixture-only-auth-secret-with-32-characters',
  AUTH_EMAIL_FROM: 'sender@example.test',
  RESEND_API_KEY: 'fixture-only-mail-key',
  ASSETS: {fetch: async () => new Response(null, {status: 404})},

};

test('admin session gates the original source operations and keeps the upstream token server side', async (t) => {
  const env = fixtures(t);
  const upstream = t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    assert.equal(url.origin, env.AI_BOT_API_BASE);
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + env.ADMIN_TOKEN);
    assert.equal(options.redirect, 'error');
    return Response.json({items: [], path: url.pathname});
  });
  const request = (path: string, options?: RequestInit) => worker.fetch(new Request(origin + path, options), env);
  assert.equal((await request(adminPath)).status, 401);
  const login = await request('/api/session/login', {
    method: 'POST', headers: {origin}, body: JSON.stringify({password: env.KINOSTREAM_ADMIN_PASSWORD}),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.ok(!cookie.includes(env.ADMIN_TOKEN));
  const headers = {cookie: cookie.split(';')[0], origin};
  assert.deepEqual(await (await request('/api/session', {headers})).json(), {authenticated: true, configured: true});
  assert.equal((await request(adminPath + '/import', {method: 'POST', headers: {...headers, origin: 'https://other.example.test'}})).status, 403);
  assert.equal((await request(adminPath + '/arbitrary', {headers})).status, 404);
  assert.equal((await request(adminPath + '/import', {headers})).status, 405);
  assert.equal(upstream.mock.callCount(), 0);
  for (const [suffix, method, body] of [
    ['', 'GET', undefined],
    ['/import', 'POST', '{"records":[]}'],
  ] as const) {
    const response = await request(adminPath + suffix, {method, headers, body});
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {items: [], path: adminPath + suffix});
    assert.equal(upstream.mock.calls.at(-1)?.arguments[1]?.body, body);
  }
  assert.equal((await request(adminPath + '/source-1/rights', {
    method: 'PATCH', headers, body: JSON.stringify({distribution_rights_verified: true}),
  })).status, 400);
  assert.equal((await request(adminPath + '/source-1/review', {
    method: 'PATCH', headers, body: JSON.stringify({action: 'approve'}),
  })).status, 400);
  const logout = await request('/api/session/logout', {method: 'POST', headers});
  assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
});

test('OTP generation rejects the high tail and preserves leading zeros', async (t) => {
  const env = fixtures(t);
  const samples = [1_000_000, 7];
  const random = t.mock.method(crypto, 'getRandomValues', (array: Uint32Array) => {
    assert.ok(samples.length > 0);
    array[0] = samples.shift()!;
    return array;
  });
  const mail = t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const payload = JSON.parse(String(options.body));
    assert.match(payload.text, /\b000007\b/);
    return Response.json({id: 'fixture-email'});
  });
  const response = await worker.fetch(new Request(origin + '/api/auth/email/start', {
    method: 'POST', headers: {origin}, body: JSON.stringify({email: 'viewer@example.test'}),
  }), env);
  assert.equal(response.status, 200);
  assert.equal(random.mock.callCount(), 2);
  assert.equal(mail.mock.callCount(), 1);
});

test('OTP verification uses the existing account for concurrent sign-ins', async (t) => {
  const env = fixtures(t);
  const email = 'viewer@example.test';
  const seed = env.DB.sqlite.prepare(`INSERT INTO auth_challenges
    (id,email_normalized,code_hash,request_ip_hash,expires_at) VALUES(?,?,?,'test',datetime('now','+1 minute'))`);
  for (const id of ['first', 'second']) seed.run(id, email, digest(env.AUTH_SESSION_SECRET + ':' + id + ':000007'));
  const submitCode = (challengeId: string, code: string) => worker.fetch(new Request(origin + '/api/auth/email/verify', {
    method: 'POST', headers: {origin}, body: JSON.stringify({challengeId, code}),
  }), env);
  assert.equal((await submitCode('first', '000008')).status, 401);
  assert.equal(env.DB.sqlite.prepare("SELECT attempts FROM auth_challenges WHERE id='first'").get()?.attempts, 1);
  const [first, second] = await Promise.all([submitCode('first', '000007'), submitCode('second', '000007')]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const {user} = await first.json();
  assert.equal((await second.json()).user.id, user.id);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM app_users').get()?.count, 1);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM user_sessions WHERE user_id=?').get(user.id)?.count, 2);
  assert.equal((await submitCode('first', '000007')).status, 400);
});

test('concurrent OTP starts send one email, retire the previous code, and preserve admission limits', async (t) => {
  const env = fixtures(t);
  const db = env.DB.sqlite;
  const seed = db.prepare(`INSERT INTO auth_challenges (id,email_normalized,code_hash,request_ip_hash,expires_at,created_at)
    VALUES(?,?,'old',?,datetime('now','+5 minutes'),strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 minutes'))`);
  const email = 'viewer@example.test';
  seed.run('old',email,'old-ip');
  const mail = t.mock.method(globalThis, 'fetch', async () => {
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM auth_challenges WHERE consumed_at IS NULL AND email_normalized=?").get(email)?.count, 1);
    assert.equal(db.prepare("SELECT attempts FROM auth_challenges WHERE id='old'").get()?.attempts, 5);
    return Response.json({id: 'fixture-email'});
  });
  const start = (email: string, ip = '192.0.2.1') => worker.fetch(new Request(origin + '/api/auth/email/start', {
    method: 'POST', headers: {origin, 'CF-Connecting-IP': ip}, body: JSON.stringify({email}),
  }), env);
  const results = await Promise.all([start(email), start(email)]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 429]);
  assert.equal((await results.find((response) => response.status === 429)!.json()).error, 'please_wait_before_retry');
  for (let i = 0; i < 5; i++) seed.run('email-' + i, 'limited@example.test', 'fixture');
  const ip = '192.0.2.2';
  for (let i = 0; i < 15; i++) seed.run('ip-' + i, i + '@example.test', digest(env.AUTH_SESSION_SECRET + ':' + ip));
  for (const response of [await start('limited@example.test'), await start('other@example.test', ip)]) {
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error, 'rate_limited');
  }
  assert.equal(mail.mock.callCount(), 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM auth_challenges WHERE email_normalized='limited@example.test' AND consumed_at IS NULL").get()?.count, 5);
});

test('media probe accepts valid HLS manifests, MP4, and WebM data', async () => {
  const hls = await probeMediaUrl('https://streams.example.test/live/master.m3u8', {
    fetchImpl: async () => new Response('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nlow.m3u8\n', {
      status: 200, headers: {'content-type': 'application/vnd.apple.mpegurl'},
    }),
  });
  assert.deepEqual(hls, {
    ok: true, kind: 'hls', finalUrl: 'https://streams.example.test/live/master.m3u8',
    status: 200, contentType: 'application/vnd.apple.mpegurl',
  });

  const mp4 = await probeMediaUrl('https://cdn.example.test/movies/trailer.mp4', {
    fetchImpl: async () => new Response(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]), {
      status: 200, headers: {'content-type': 'video/mp4'},
    }),
  });
  assert.equal(mp4.ok, true);
  if (mp4.ok) {
    assert.equal(mp4.kind, 'mp4');
    assert.equal(mp4.status, 200);
  }

  const webm = await probeMediaUrl('https://cdn.example.test/clip', {
    fetchImpl: async () => new Response(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]), {
      status: 200, headers: {'content-type': 'application/octet-stream'},
    }),
  });
  assert.equal(webm.ok, true);
  if (webm.ok) assert.equal(webm.kind, 'webm');
});

test('media probe rejects HTML redirects, private redirect targets, and redirect loops', async () => {
  const requests: string[] = [];
  const htmlRedirect = (async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(init?.method, 'GET');
    assert.equal(init?.redirect, 'manual');
    requests.push(String(input));
    if (String(input) === 'https://cgicg24.com/video.m3u8') {
      return new Response(null, {status: 302, headers: {location: 'https://landing.example.test/watch'}});
    }
    return new Response('<!DOCTYPE html><html><body>Redirecting…</body></html>', {
      status: 200, headers: {'content-type': 'text/html; charset=UTF-8'},
    });
  }) as typeof fetch;

  const redirected = await probeMediaUrl('https://cgicg24.com/video.m3u8', {fetchImpl: htmlRedirect});
  assert.equal(redirected.ok, false);
  if (!redirected.ok) {
    assert.equal(redirected.error, 'html_response');
    assert.equal(redirected.finalUrl, 'https://landing.example.test/watch');
    assert.equal(redirected.status, 200);
  }
  assert.deepEqual(requests, ['https://cgicg24.com/video.m3u8', 'https://landing.example.test/watch']);

  const privateRedirect = await probeMediaUrl('https://short.example.test/go', {
    fetchImpl: async () => new Response(null, {status: 302, headers: {location: 'http://127.0.0.1/admin'}}),
  });
  assert.equal(privateRedirect.ok, false);
  if (!privateRedirect.ok) assert.equal(privateRedirect.error, 'invalid_redirect');

  const looped = await probeMediaUrl('https://loop.example.test/start', {
    fetchImpl: async () => new Response(null, {status: 302, headers: {location: '/start'}}),
    maxRedirects: 2,
  });
  assert.equal(looped.ok, false);
  if (!looped.ok) assert.equal(looped.error, 'too_many_redirects');
});

test('media probe reports unreachable, timeout, HTML pages, and non-media responses', async () => {
  const unreachable = await probeMediaUrl('https://down.example.test/live.m3u8', {
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  });
  assert.equal(unreachable.ok, false);
  if (!unreachable.ok) assert.equal(unreachable.error, 'unreachable');

  const timedOut = await probeMediaUrl('https://slow.example.test/live.m3u8', {
    fetchImpl: async () => { throw new DOMException('The operation was aborted', 'AbortError'); },
  });
  assert.equal(timedOut.ok, false);
  if (!timedOut.ok) assert.equal(timedOut.error, 'timeout');

  const homePage = await probeMediaUrl('https://cg51.com/', {
    fetchImpl: async () => new Response('<!DOCTYPE html><html lang="zh-CN"><body>home</body></html>', {
      status: 200, headers: {'content-type': 'text/html; charset=utf-8'},
    }),
  });
  assert.equal(homePage.ok, false);
  if (!homePage.ok) assert.equal(homePage.error, 'html_response');

  const notManifest = await probeMediaUrl('https://site.example.test/video.m3u8', {
    fetchImpl: async () => new Response('{"error":"forbidden"}', {status: 200, headers: {'content-type': 'application/json'}}),
  });
  assert.equal(notManifest.ok, false);
  if (!notManifest.ok) assert.equal(notManifest.error, 'hls_manifest_invalid');

  const htmlMp4 = await probeMediaUrl('https://site.example.test/video.mp4', {
    fetchImpl: async () => new Response('<html><body>login required</body></html>', {status: 200, headers: {'content-type': 'text/html'}}),
  });
  assert.equal(htmlMp4.ok, false);
  if (!htmlMp4.ok) assert.equal(htmlMp4.error, 'html_response');

  const missing = await probeMediaUrl('https://site.example.test/video.mp4', {
    fetchImpl: async () => new Response(null, {status: 404}),
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.error, 'http_error');
    assert.equal(missing.status, 404);
  }

  const blocked = await probeMediaUrl('http://169.254.169.254/latest/meta-data/');
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.error, 'blocked_url');

  const badScheme = await probeMediaUrl('javascript:alert(1)');
  assert.equal(badScheme.ok, false);
  if (!badScheme.ok) assert.equal(badScheme.error, 'invalid_url');
});

test('admin source validation rejects HTML pages before import while keeping uploaded auto-publish', async (t) => {
  const env = fixtures(t);
  const token = await issueSession(env);
  const cookie = '__Host-kinostream_admin=' + token;
  const headers = {cookie, origin, 'content-type': 'application/json'};
  const request = (path: string, options?: RequestInit) => worker.fetch(new Request(origin + path, options), env);
  const probeCalls: string[] = [];
  let upstreamCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = String(input);
    if (target.startsWith(env.AI_BOT_API_BASE!)) {
      upstreamCalls += 1;
      return Response.json({source_ids: ['source-1'], path: new URL(target).pathname, sent: init?.body ?? null});
    }
    probeCalls.push(target);
    if (target === 'https://streams.example.test/live/master.m3u8') {
      return new Response('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n', {
        status: 200, headers: {'content-type': 'application/vnd.apple.mpegurl'},
      });
    }
    if (target === 'https://cgicg24.com/video.m3u8') {
      return new Response(null, {status: 302, headers: {location: 'https://cgicg24.com/'}});
    }
    if (target === 'https://cgicg24.com/') {
      return new Response('<!DOCTYPE html><html><body>player page</body></html>', {
        status: 200, headers: {'content-type': 'text/html'},
      });
    }
    throw new TypeError('unexpected fetch ' + target);
  });

  const anonymous = await request(adminPath + '/validate', {
    method: 'POST', headers: {origin, 'content-type': 'application/json'},
    body: JSON.stringify({url: 'https://streams.example.test/live/master.m3u8'}),
  });
  assert.equal(anonymous.status, 401);
  const foreign = await request(adminPath + '/validate', {
    method: 'POST', headers: {...headers, origin: 'https://other.example.test'},
    body: JSON.stringify({url: 'https://streams.example.test/live/master.m3u8'}),
  });
  assert.equal(foreign.status, 403);
  assert.equal(probeCalls.length, 0);

  const valid = await request(adminPath + '/validate', {
    method: 'POST', headers, body: JSON.stringify({url: 'https://streams.example.test/live/master.m3u8'}),
  });
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), {
    valid: true, kind: 'hls', finalUrl: 'https://streams.example.test/live/master.m3u8',
    status: 200, contentType: 'application/vnd.apple.mpegurl',
  });

  const html = await request(adminPath + '/validate', {
    method: 'POST', headers, body: JSON.stringify({url: 'https://cgicg24.com/video.m3u8'}),
  });
  assert.equal(html.status, 200);
  const htmlBody = await html.json();
  assert.equal(htmlBody.valid, false);
  assert.equal(htmlBody.error, 'html_response');
  assert.equal(htmlBody.finalUrl, 'https://cgicg24.com/');
  assert.match(htmlBody.message, /HTML/);

  const importHtml = await request(adminPath + '/import', {
    method: 'POST', headers,
    body: JSON.stringify({provider: 'kinostream', records: [
      {external_id: 'admin-direct-bad', title: 'Web page', stream_url: 'https://cgicg24.com/video.m3u8'},
    ]}),
  });
  assert.equal(importHtml.status, 422);
  const rejection = await importHtml.json();
  assert.equal(rejection.error, 'invalid_stream_url');
  assert.equal(rejection.details[0].external_id, 'admin-direct-bad');
  assert.equal(rejection.details[0].error, 'html_response');
  assert.equal(upstreamCalls, 0);

  const importValid = await request(adminPath + '/import', {
    method: 'POST', headers,
    body: JSON.stringify({provider: 'kinostream', records: [
      {external_id: 'admin-direct-ok', title: 'Live', stream_url: 'https://streams.example.test/live/master.m3u8'},
    ]}),
  });
  assert.equal(importValid.status, 200);
  assert.equal((await importValid.json()).source_ids[0], 'source-1');
  assert.equal(upstreamCalls, 1);

  // Uploaded Cloudflare Stream videos reach import only after provider processing completed,
  // so the automatic publication path must not add another URL probe.
  const uploaded = await request(adminPath + '/import', {
    method: 'POST', headers,
    body: JSON.stringify({provider: 'cloudflare_stream', records: [
      {external_id: 'cf-uid', title: 'Uploaded', stream_url: 'https://upload.example.test/cf-uid/manifest/video.m3u8', status: 'approved', publication_status: 'published'},
    ]}),
  });
  assert.equal(uploaded.status, 409);
  assert.equal((await uploaded.json()).error, 'manual_review_required');
  assert.equal(upstreamCalls, 1);
});

test('inactive accounts consume the OTP without getting a wallet or session', async (t) => {
  const env = fixtures(t);
  const db = env.DB.sqlite;
  for (const status of ['suspended', 'deleted']) {
    const email = status + '@example.test';
    db.prepare('INSERT INTO app_users(id,email_normalized,account_status) VALUES(?,?,?)').run(status,email,status);
    db.prepare(`INSERT INTO auth_challenges(id,email_normalized,code_hash,request_ip_hash,expires_at)
      VALUES(?,?,?,'fixture',datetime('now','+1 minute'))`)
      .run(status,email,digest(env.AUTH_SESSION_SECRET + ':' + status + ':000007'));
    const verify = () => worker.fetch(new Request(origin + '/api/auth/email/verify', {
      method: 'POST', headers: {origin}, body: JSON.stringify({challengeId: status, code: '000007'}),
    }), env);
    const denied = await verify();
    assert.equal(denied.status, 403);
    const payload = await denied.json();
    assert.equal(payload.error, 'account_not_active');
    assert.match(payload.message, /Tài khoản.*không hoạt động/);
    assert.equal(denied.headers.get('set-cookie'), null);
    assert.ok(db.prepare('SELECT consumed_at FROM auth_challenges WHERE id=?').get(status)?.consumed_at);
    assert.equal(db.prepare('SELECT account_status FROM app_users WHERE id=?').get(status)?.account_status,status);
    assert.equal((await verify()).status, 400);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM wallet_accounts').get()?.count,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_sessions').get()?.count,0);
});

test('approval is bulk-only and rights evidence must pass the server verifier', async (t) => {
  const env = fixtures(t);
  const token = await issueSession(env);
  env.EVIDENCE_VERIFIER_URL = 'https://evidence.example.test/verify';
  env.EVIDENCE_VERIFIER_TOKEN = 'fixture-evidence-verifier-token';
  const headers = {cookie: '__Host-kinostream_admin=' + token, origin, 'content-type': 'application/json'};
  const calls: Array<{url: string; body: Record<string, unknown>}> = [];
  t.mock.method(globalThis, 'fetch', async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({url, body});
    if (url === env.EVIDENCE_VERIFIER_URL) {
      return Response.json({
        verified: true, attestation_id: 'server-attestation-1',
        expires_at: '2099-12-31T00:00:00.000Z',
        checks: {distribution_rights: 'verified', age: 'verified', consent: 'verified'},
      });
    }
    return Response.json({saved: true});
  });
  const request = (path: string, method: string, body?: unknown) => worker.fetch(new Request(origin + path, {
    method, headers, ...(body === undefined ? {} : {body: JSON.stringify(body)}),
  }), env);

  const individualApprove = await request(adminPath + '/source-1/review', 'PATCH', {
    action: 'approve', reason: 'Try individual approval without evidence.',
  });
  assert.equal(individualApprove.status, 400);
  assert.equal((await individualApprove.json()).error, 'bulk_approval_required');
  assert.equal(calls.length, 0);

  const missingEvidence = await request(adminPath + '/source-1/rights', 'PATCH', {
    reason: 'Missing evidence references.',
  });
  assert.equal(missingEvidence.status, 400);
  assert.equal((await missingEvidence.json()).error, 'complete_rights_evidence_required');
  assert.equal(calls.length, 0);

  const secondPage = await request(adminPath + '?limit=500&offset=500', 'GET');
  assert.equal(secondPage.status, 200);
  assert.equal(new URL(calls[0].url).searchParams.get('limit'), '500');
  assert.equal(new URL(calls[0].url).searchParams.get('offset'), '500');

  const poster = await request(adminPath + '/source-1', 'PATCH', {
    thumbnail_url: 'https://img.example.test/source-1-poster.jpg',
    reason: 'Admin attached the real poster for this VOD.',
  });
  assert.equal(poster.status, 200);
  assert.ok(calls.some((call) => call.url.endsWith('/source-1') && call.body.thumbnail_url === 'https://img.example.test/source-1-poster.jpg'));

  const evidenceRefs = {
    distribution_evidence_ref: 'https://evidence.example.test/distribution.pdf',
    age_evidence_ref: 'https://evidence.example.test/age.pdf',
    consent_evidence_ref: 'https://evidence.example.test/consent.pdf',
    rights_holder: 'Verified rights holder',
    license_reference: 'LIC-TEST-001',
  };
  const rights = await request(adminPath + '/source-1/rights', 'PATCH', {
    reason: 'Verify evidence through the configured server verifier.', ...evidenceRefs,
  });
  assert.equal(rights.status, 200);
  const rightsCall = calls.find((call) => call.url.endsWith('/source-1/rights'));
  assert.ok(rightsCall);
  assert.equal(rightsCall.body.distribution_rights_verified, true);
  assert.equal(rightsCall.body.age_verified, true);
  assert.equal(rightsCall.body.consent_verified, true);
  assert.equal(rightsCall.body.rights_holder, 'Verified rights holder');
  assert.equal(rightsCall.body.license_reference, 'LIC-TEST-001');
  assert.equal(rightsCall.body.rights_evidence_url, evidenceRefs.distribution_evidence_ref);
  assert.equal(rightsCall.body.valid_until, '2099-12-31T00:00:00.000Z');
  assert.equal('manual_attestation' in rightsCall.body, false);
  assert.equal('safety_status' in rightsCall.body, false);
  assert.equal('publication_status' in rightsCall.body, false);

  const requestChanges = await request(adminPath + '/source-1/review', 'PATCH', {
    action: 'request_changes', reason: 'Please supply the missing source evidence.',
  });
  assert.equal(requestChanges.status, 200);
  const requestCall = calls.find((call) => call.url.endsWith('/source-1/review'));
  assert.equal(requestCall?.body.action, 'request_changes');
  assert.equal('manual_attestation' in (requestCall?.body || {}), false);

  const audit = await request(adminPath + '/audit', 'GET');
  assert.equal(audit.status, 200);
  const auditItems = (await audit.json() as {items: Array<Record<string, unknown>>}).items;
  assert.equal(auditItems.length, 3);
  assert.ok(auditItems.some((item) => item.action === 'poster_update'));
  assert.ok(auditItems.some((item) => item.action === 'rights'));
  assert.ok(auditItems.some((item) => item.action === 'request_changes'));
  assert.ok(auditItems.every((item) => item.reviewer_id === 'kinostream-admin' && item.outcome === 'succeeded'));
  assert.ok(auditItems.every((item) => typeof item.completed_at === 'string'));
});

test('manual admin attestation requires all four explicit checks and stores an audit-bound attestation', async (t) => {
  const env = fixtures(t);
  const token = await issueSession(env);
  env.AI_BOT_API_BASE = 'https://ai-bot-preview.opeclax-ai.workers.dev';
  env.ADMIN_TOKEN = 'preview-admin-token';
  const headers = {cookie: '__Host-kinostream_admin=' + token, origin, 'content-type': 'application/json'};
  const calls: Array<{url: string; body: Record<string, any>}> = [];
  t.mock.method(globalThis, 'fetch', async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({url: String(input), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, any>});
    return Response.json({saved: true});
  });
  const evidence = {
    distribution_evidence_ref: 'https://evidence.example.test/license.pdf',
    age_evidence_ref: 'https://evidence.example.test/age-record.pdf',
    consent_evidence_ref: 'https://evidence.example.test/consent.pdf',
    rights_holder: 'Verified rights holder',
    license_reference: 'LIC-MANUAL-001',
  };
  const missing = await worker.fetch(new Request(origin + adminPath + '/source-manual/rights', {
    method: 'PATCH', headers, body: JSON.stringify({
      ...evidence, verification_mode: 'manual_admin_attestation',
      manual_attestation: {distribution_rights: true, adult_age: true, informed_consent: true, content_safety: false},
      safety_review_notes: 'Reviewed the video and records.',
      reason: 'Manual evidence review with one missing confirmation.',
    }),
  }), env);
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error, 'complete_manual_attestation_required');
  assert.equal(calls.length, 0);

  const response = await worker.fetch(new Request(origin + adminPath + '/source-manual/rights', {
    method: 'PATCH', headers, body: JSON.stringify({
      ...evidence,
      verification_mode: 'manual_admin_attestation',
      manual_attestation: {distribution_rights: true, adult_age: true, informed_consent: true, content_safety: true},
      safety_review_notes: 'Reviewed the complete VOD and all four evidence categories.',
      reason: 'Admin manually checked all four VOD publication requirements.',
    }),
  }), env);
  assert.equal(response.status, 200);
  const forwarded = calls.find((call) => call.url.endsWith('/source-manual/rights'));
  assert.ok(forwarded);
  assert.equal(forwarded.body.rights_status, 'verified');
  assert.equal(forwarded.body.safety_status, 'ADMIN_REVIEWED_SAFE');
  assert.equal(forwarded.body.distribution_rights_verified, true);
  assert.equal(forwarded.body.age_verified, true);
  assert.equal(forwarded.body.consent_verified, true);
  assert.equal(forwarded.body.rights_holder, 'Verified rights holder');
  assert.equal(forwarded.body.license_reference, 'LIC-MANUAL-001');
  assert.equal(forwarded.body.rights_evidence_url, evidence.distribution_evidence_ref);
  assert.equal(forwarded.body.verification_method, 'manual_admin_attestation');
  assert.equal(forwarded.body.manual_attestation.content_safety, true);
  assert.equal(forwarded.body.manual_attestation.audit_id, forwarded.body.verification_attestation_id);
  assert.ok(Date.parse(forwarded.body.valid_until) > Date.now());

  const audit = await worker.fetch(new Request(origin + adminPath + '/audit', {headers}), env);
  assert.equal(audit.status, 200);
  const items = (await audit.json() as {items: Array<Record<string, any>>}).items;
  const entry = items.find((item) => item.source_id === 'source-manual' && item.action === 'rights');
  assert.ok(entry);
  assert.equal(entry.outcome, 'succeeded');
  const auditAttestation = typeof entry.attestation_json === 'string' ? JSON.parse(entry.attestation_json) : entry.attestation_json;
  assert.equal(auditAttestation.verification_method, 'manual_admin_attestation');
  assert.equal(auditAttestation.manual_checks.content_safety, true);
});

test('bulk approval is proxied and audited without per-video attestation checkboxes', async (t) => {
  const env = fixtures(t);
  const token = await issueSession(env);
  env.AI_BOT_API_BASE = 'https://ai-bot-preview.opeclax-ai.workers.dev';
  env.ADMIN_TOKEN = 'preview-admin-token';
  const headers = {cookie: '__Host-kinostream_admin=' + token, origin, 'content-type': 'application/json'};
  const calls: Array<{url: string; body: Record<string, unknown>}> = [];
  t.mock.method(globalThis, 'fetch', async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({url: String(input), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>});
    return Response.json({ok: true, action: 'approve', applied: 2, source_ids: ['source-1', 'source-2'], status: 'approved'});
  });
  const body = {
    action: 'approve',
    reason: 'Owner bulk approval; backend independently checks rights, safety and VOD eligibility.',
    source_ids: ['source-1', 'source-2'],
  };
  const response = await worker.fetch(new Request(origin + adminPath + '/review-bulk', {
    method: 'POST', headers, body: JSON.stringify(body),
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true, action: 'approve', applied: 2, source_ids: ['source-1', 'source-2'], status: 'approved'});
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, '/api/admin/video-sources/review-bulk');
  assert.deepEqual(calls[0].body.source_ids, ['source-1', 'source-2']);
  assert.equal('manual_attestation' in calls[0].body, false);

  const audit = await worker.fetch(new Request(origin + adminPath + '/audit', {headers}), env);
  assert.equal(audit.status, 200);
  const items = (await audit.json() as {items: Array<Record<string, unknown>>}).items;
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((item) => item.source_id).sort(), ['source-1', 'source-2']);
  assert.ok(items.every((item) => item.action === 'approve' && item.outcome === 'succeeded'));
});

test('admin import blocks child-safety signals before calling the catalog upstream', async (t) => {
  const env = fixtures(t);
  const token = await issueSession(env);
  const headers = {cookie: '__Host-kinostream_admin=' + token, origin, 'content-type': 'application/json'};
  let upstreamCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    upstreamCalls += 1;
    return Response.json({source_ids: ['should-not-be-created']});
  });
  const response = await worker.fetch(new Request(origin + adminPath + '/import', {
    method: 'POST',
    headers,
    body: JSON.stringify({provider: 'kinostream', records: [{
      external_id: 'unsafe-candidate',
      title: 'Minor sexual exploitation allegation',
      category: 'documentary',
      stream_url: 'https://media.example.test/item.m3u8',
    }]}),
  }), env);
  assert.equal(response.status, 422);
  assert.equal((await response.json()).moderation_status, 'BLOCKED_18+');
  assert.equal(upstreamCalls, 0);
});
