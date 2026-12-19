import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker';

const origin = 'https://kinostream.example.test';
const adminPath = '/api/admin/video-sources';
const env: Parameters<typeof worker.fetch>[1] = {
  KINOSTREAM_ADMIN_PASSWORD: 'fixture-only-password',
  KINOSTREAM_SESSION_SECRET: 'fixture-only-session-secret-with-32-characters',
  AI_BOT_API_BASE: 'https://catalog.example.test',
  ADMIN_TOKEN: 'fixture-only-upstream-token',
  AUTH_SESSION_SECRET: 'fixture-only-auth-secret-with-32-characters',
  AUTH_EMAIL_FROM: 'sender@example.test',
  RESEND_API_KEY: 'fixture-only-mail-key',
  ASSETS: {fetch: async () => new Response(null, {status: 404})},
  DB: {
    prepare() {
      return {
        bind() { return this; },
        async all() { return {results: [], success: true}; },
        async first() { return null; },
        async run() { return {success: true}; },
      };
    },
  },
};

test('admin session gates the original source operations and keeps the upstream token server side', async (t) => {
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

test('OTP verification rejects the wrong code and accepts an existing challenge digest', async () => {
  const id = 'fixture-challenge';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.AUTH_SESSION_SECRET + ':' + id + ':000007'));
  const challenge = {
    id,
    email_normalized: 'viewer@example.test',
    code_hash: Buffer.from(digest).toString('hex'),
    attempts: 0,
    expires_at: new Date(Date.now() + 60000).toISOString(),
    consumed_at: null,
  };
  const writes: string[] = [];
  const fixture = {...env, DB: {
    prepare(query: string) {
      return {
        bind() { return this; },
        async all() { return {results: [], success: true}; },
        async first<T>() { return query.includes('FROM auth_challenges') ? challenge as T : null; },
        async run() { writes.push(query); return {success: true}; },
      };
    },
  }};
  const submitCode = (code: string) => worker.fetch(new Request(origin + '/api/auth/email/verify', {
    method: 'POST', headers: {origin}, body: JSON.stringify({challengeId: id, code}),
  }), fixture);
  assert.equal((await submitCode('000008')).status, 401);
  assert.equal(writes.length, 1);
  assert.match(writes[0], /attempts=attempts\+1/);
  const success = await submitCode('000007');
  assert.equal(success.status, 200);
  assert.match(success.headers.get('set-cookie') ?? '', /__Host-vitamin_live_session=/);
});
