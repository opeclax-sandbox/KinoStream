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

test('public catalog and playback expose only explicitly approved sources', async (t) => {
  const {request} = preview(t);
  const upstreamCalls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    upstreamCalls.push(url.pathname);
    if (url.pathname === '/api/video-catalog') {
      return Response.json({items: [
        {id: 'approved-1', title: 'Approved title', thumbnail_url: 'https://cdn.example.test/approved.jpg'},
        {id: 'pending-1', title: 'Pending title', thumbnail_url: 'https://cdn.example.test/pending.jpg'},
        {id: 'blocked-1', title: 'Blocked title', thumbnail_url: 'https://cdn.example.test/blocked.jpg'},
        {id: 'unknown-1', title: 'Unknown status', thumbnail_url: 'https://cdn.example.test/unknown.jpg'},
      ], total: 4});
    }
    if (url.pathname === '/api/admin/video-sources') {
      assert.equal(url.searchParams.get('status'), 'approved');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-admin-token');
      return Response.json({items: [{id: 'approved-1', status: 'approved', thumbnail_url: 'https://cdn.example.test/admin-approved-cover.jpg'}]});
    }
    if (url.pathname === '/api/video-sources/approved-1/playback') {
      return Response.json({stream_url: 'https://playback.example.test/approved.m3u8'});
    }
    return Response.json({error: 'unexpected_source'}, {status: 404});
  });

  const catalog = await request('/api/video-catalog');
  assert.equal(catalog.status, 200);
  assert.equal(catalog.headers.get('cache-control'), 'no-store');
  const data = await catalog.json();
  assert.deepEqual(data.items.map((item: {id: string}) => item.id), ['approved-1']);
  assert.ok(data.items.every((item: {moderation_status: string}) => item.moderation_status === 'approved'));
  assert.equal(data.items[0].thumbnail_url, 'https://cdn.example.test/admin-approved-cover.jpg');
  assert.equal(JSON.stringify(data).includes('pending.jpg'), false);
  assert.equal(JSON.stringify(data).includes('Pending title'), false);
  assert.equal(data.total, 1);

  const pendingPlayback = await request('/api/video-sources/pending-1/playback');
  await expectError(pendingPlayback, 404, 'source_not_approved');
  assert.deepEqual(upstreamCalls, ['/api/video-catalog', '/api/admin/video-sources', '/api/video-catalog', '/api/admin/video-sources']);

  const approvedPlayback = await request('/api/video-sources/approved-1/playback');
  assert.equal(approvedPlayback.status, 200);
  assert.equal((await approvedPlayback.json()).stream_url, 'https://playback.example.test/approved.m3u8');
  assert.deepEqual(upstreamCalls, [
    '/api/video-catalog', '/api/admin/video-sources',
    '/api/video-catalog', '/api/admin/video-sources',
    '/api/video-catalog', '/api/admin/video-sources', '/api/video-sources/approved-1/playback',
  ]);
});

test('public catalog fails closed when the upstream payload has no items array', async (t) => {
  const {request} = preview(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({items: null}));
  await expectError(await request('/api/video-catalog'), 502, 'catalog_unavailable');
});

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
  assert.equal(data.capabilities.liveStreaming, 'stream_provider_secrets_required');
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
  await expectError(await request('/api/public/live-rooms'), 503, 'database_not_ready');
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

test('a verified, age-verified creator can create, reuse, and end one live input', async (t) => {
  const {db, mutate, seedCreator} = preview(t, {stream: true});
  const cookie = seedCreator();
  const input = {uid: 'provider-input', rtmps: {url: 'rtmps://ingest.example.test', streamKey: 'private-test-key'}, playback: {hls: playback}};
  const provider = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    const endpoint = new URL(String(url)).pathname;
    if (init?.method === 'PUT') return Response.json({success: false}, {status: 503});
    return Response.json({success: true, result: input});
  });
  const start = '/api/creator/live/start';
  const end = '/api/creator/live/end';
  const details = {title: '  Test broadcast  ', description: '  Fixture description  '};

  db.exec("UPDATE age_verifications SET expires_at='2000-01-01'");
  await expectError(await mutate(start, details, {cookie}), 403, 'verified_age_required');
  assert.equal(provider.mock.callCount(), 0);
  db.exec('UPDATE age_verifications SET expires_at=NULL');

  const created = await mutate(start, details, {cookie});
  assert.equal(created.status, 201);
  const {roomId, ingest, playbackUrl} = await created.json();
  assert.deepEqual(ingest, input.rtmps);
  assert.equal(playbackUrl, playback);
  const room = db.prepare('SELECT title, description, status, playback_url FROM live_rooms WHERE id=?').get(roomId);
  assert.deepEqual({...room}, {title: 'Test broadcast', description: 'Fixture description', status: 'scheduled', playback_url: playback});

  const reused = await mutate(start, details, {cookie});
  assert.equal(reused.status, 200);
  assert.equal((await reused.json()).roomId, roomId);
  assert.equal(db.prepare('SELECT count(*) AS count FROM live_rooms').get()?.count, 1);
  assert.deepEqual(provider.mock.calls.map(({arguments: [url, init]}) => [new URL(String(url)).pathname.split('/').at(-1), init?.method]), [
    ['live_inputs', 'POST'], ['provider-input', 'GET'],
  ]);

  await expectError(await mutate(end, {roomId}, {cookie}), 503, 'stream_provider_unavailable');
  assert.equal(db.prepare('SELECT status FROM live_rooms WHERE id=?').get(roomId)?.status, 'scheduled');
  provider.mock.mockImplementationOnce(async () => Response.json({success: true, result: input}));
  const ended = await mutate(end, {roomId}, {cookie});
  assert.equal(ended.status, 200);
  assert.deepEqual(await ended.json(), {ok: true, roomId, status: 'ended'});
  assert.equal(db.prepare('SELECT status FROM live_rooms WHERE id=?').get(roomId)?.status, 'ended');
  assert.match(String(provider.mock.calls[3].arguments[0]), /\/provider-input$/);
  assert.equal(provider.mock.calls[3].arguments[1]?.method, 'PUT');
  assert.deepEqual(JSON.parse(String(provider.mock.calls[3].arguments[1]?.body)), {enabled: false});
});

test('public directories show only verified creators and playable live rooms, even when status polling fails', async (t) => {
  const {db, request, seedCreator} = preview(t, {stream: true});
  seedCreator();
  db.exec(`
    INSERT INTO app_users(id) VALUES('pending-user');
    INSERT INTO creator_profiles(id, user_id, handle, display_name)
      VALUES('pending', 'pending-user', 'pending', 'Pending Creator');
  `);
  for (const handle of ['outage', 'offline', 'blank', 'missing']) {
    db.prepare('INSERT INTO app_users(id) VALUES(?)').run(handle);
    db.prepare("INSERT INTO creator_profiles(id, user_id, handle, display_name, verification_status) VALUES(?,?,?,?,'verified')")
      .run(handle, handle, handle, handle);
  }
  const insert = db.prepare(`
    INSERT INTO live_rooms(id, creator_id, title, status, stream_provider, provider_room_ref, playback_url)
    VALUES(?, ?, ?, ?, 'cloudflare_stream', ?, ?)
  `);
  insert.run('connecting', 'host', 'Connected broadcast', 'scheduled', 'new-input', playback);
  insert.run('outage', 'outage', 'Last known live broadcast', 'live', 'outage-input', playback);
  insert.run('offline', 'offline', 'Offline broadcast', 'live', 'offline-input', playback);
  insert.run('blank', 'blank', 'Blank playback', 'live', null, '  ');
  insert.run('missing', 'missing', 'Missing playback', 'live', null, null);
  insert.run('pending', 'pending', 'Unverified broadcast', 'live', null, playback);
  insert.run('ended', 'host', 'Finished broadcast', 'ended', null, playback);
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL) => {
    const input = new URL(String(url)).pathname.split('/').at(-1);
    if (input === 'outage-input') return Response.json({success: false}, {status: 503});
    return Response.json({success: true, result: {status: input === 'new-input' ? 'reconnected' : 'disconnected'}});
  });

  const response = await request('/api/public/live-rooms');
  assert.equal(response.status, 200);
  const {items, freeViewing} = await response.json();
  assert.equal(freeViewing, true);
  assert.deepEqual(items.map(({id}: {id: string}) => id).sort(), ['connecting', 'outage']);
  const connected = items.find(({id}: {id: string}) => id === 'connecting');
  assert.equal(connected.playback_url, playback);
  assert.equal(connected.creator_handle, 'on-air');
  assert.ok(connected.started_at);
  assert.equal(connected.provider_room_ref, undefined);

  const creators = await request('/api/public/creators');
  assert.equal(creators.status, 200);
  const directory = await creators.json();
  assert.deepEqual(directory.items.filter(({handle}: {handle: string}) => handle === 'on-air' || handle === 'pending').map(({handle, is_live}: {handle: string; is_live: number}) => ({handle, is_live})), [
    {handle: 'on-air', is_live: 1},
  ]);
});
