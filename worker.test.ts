import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync, type SQLInputValue} from 'node:sqlite';
import {createHash} from 'node:crypto';
import worker from './worker';

const origin = 'https://kinostream.example.test';
const adminPath = '/api/admin/video-sources';
function database(t: TestContext) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const migrations = new URL('./migrations/', import.meta.url);
  for (const file of readdirSync(migrations).filter((file) => file.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  function prepare(query: string) {
    const statement = sqlite.prepare(query);
    let args: SQLInputValue[] = [];
    // Node SQLite takes numbered parameters as named bindings.
    const execute = <T>(callback: (...values: SQLInputValue[]) => T): T =>
      callback(...args);
    const bindings = () => Object.fromEntries(args.map((value, i) => ['?' + (i + 1), value]));
    const numbered = /\?\d/.test(query);
    const allRows = () => numbered ? statement.all(bindings()) : execute((...values) => statement.all(...values));
    const run = () => numbered ? statement.run(bindings()) : execute((...values) => statement.run(...values));
    return {
      bind(...values: unknown[]) { args = values as SQLInputValue[]; return this; },
      async all<T>() { return {success: true, results: allRows() as T[]}; },
      async first<T>() { return (allRows()[0] ?? null) as T | null; },
      async run() { return {success: true, meta: {changes: Number(run().changes)}}; },
      executeBatch<T>() {
        if (/^SELECT/i.test(query)) return {success: true, results: allRows() as T[]};
        return {success: true, results: [] as T[], meta: {changes: Number(run().changes)}};
      },
    };
  }
  return {
    sqlite,
    prepare,
    async batch<T>(statements: ReturnType<typeof prepare>[]) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map((statement) => statement.executeBatch<T>());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function fixtures(t: TestContext): Parameters<typeof worker.fetch>[1] & {DB: ReturnType<typeof database>} {
  return {...config, DB: database(t)};
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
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
    ['/source-1/rights', 'PATCH', '{"distribution_rights_verified":true}'],
    ['/source-1/review', 'PATCH', '{"action":"approve"}'],
  ] as const) {
    const response = await request(adminPath + suffix, {method, headers, body});
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {items: [], path: adminPath + suffix});
    assert.equal(upstream.mock.calls.at(-1)?.arguments[1]?.body, body);
  }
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

test('Live inputs support HLS, reuse the winning room, and disable ingest before ending', async (t) => {
  const env = {...fixtures(t), STREAM_ACCOUNT_ID: 'fixture-account', STREAM_API_TOKEN: 'fixture-stream-token'};
  const db = env.DB.sqlite;
  db.exec(`
    INSERT INTO app_users(id,email_normalized,role) VALUES('user-1','creator@example.test','creator');
    INSERT INTO creator_profiles(id,user_id,handle,display_name,verification_status) VALUES('creator-1','user-1','creator','Creator','verified');
    INSERT INTO age_verifications(id,user_id,provider,status) VALUES('age-1','user-1','fixture','verified');
  `);
  db.prepare("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES(?, 'user-1', datetime('now','+1 minute'))").run(digest('fixture-session'));
  let created = 0;
  const deleted: string[] = [];
  let failDisable = true;
  const disabled: string[] = [];
  let release!: () => void;
  const bothStarted = new Promise<void>((resolve) => { release = resolve; });
  const input = (uid: string) => ({uid, playback: {hls: 'https://stream.example.test/' + uid}, rtmps: {url: 'rtmps://example.test/live', streamKey: 'fixture-' + uid}});
  t.mock.method(globalThis,'fetch',async (url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      const payload = JSON.parse(String(init.body));
      assert.equal(payload.recording.mode, 'automatic');
      assert.ok(!('deleteRecordingAfterDays' in payload));
      const uid = 'input-' + ++created;
      if (created === 2) release();
      await bothStarted;
      return Response.json({success: true, result: input(uid)});
    }
    const uid = new URL(url).pathname.split('/').at(-1)!;
    if (init.method === 'DELETE') deleted.push(uid);
    if (init.method === 'PUT') {
      assert.deepEqual(JSON.parse(String(init.body)), {enabled: false});
      assert.equal(db.prepare('SELECT status FROM live_rooms WHERE provider_room_ref=?').get(uid)?.status, 'scheduled');
      if (failDisable) return Response.json({success: false}, {status: 502});
      disabled.push(uid);
    }
    return Response.json({success: true, result: input(uid)});
  });
  const start = () => worker.fetch(new Request(origin + '/api/creator/live/start', {
    method: 'POST', headers: {origin, cookie: '__Host-vitamin_live_session=fixture-session'},
    body: JSON.stringify({title: 'Fixture live room'}),
  }), env);
  const [a,b] = await Promise.all([start(),start()]);
  assert.deepEqual([a.status,b.status].sort(),[200,201]);
  const roomId = (await a.json()).roomId;
  assert.equal((await b.json()).roomId, roomId);
  const rooms = db.prepare('SELECT id,provider_room_ref FROM live_rooms').all();
  assert.equal(rooms.length,1);
  assert.equal(rooms[0].id,roomId);
  assert.deepEqual(deleted, ['input-1','input-2'].filter((uid) => uid !== rooms[0].provider_room_ref));

  const end = () => worker.fetch(new Request(origin + '/api/creator/live/end', {
    method: 'POST', headers: {origin, cookie: '__Host-vitamin_live_session=fixture-session'},
    body: JSON.stringify({roomId}),
  }), env);
  const failed = await end();
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), {error: 'stream_provider_unavailable'});
  assert.equal(db.prepare('SELECT status FROM live_rooms WHERE id=?').get(roomId)?.status, 'scheduled');

  failDisable = false;
  const ended = await end();
  assert.equal(ended.status, 200);
  assert.deepEqual(disabled, [rooms[0].provider_room_ref]);
  assert.equal(db.prepare('SELECT status FROM live_rooms WHERE id=?').get(roomId)?.status, 'ended');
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
