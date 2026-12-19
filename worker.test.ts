import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker';

const origin = 'https://preview.example.test';
const room = {id: 'existing-room', provider_room_ref: 'provider-input', playback_url: null};
const env = {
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

function request(path: string, body?: string, method = 'POST') {
  return worker.fetch(new Request(origin + path, {
    method,
    headers: {origin, cookie: '__Host-vitamin_live_session=fixture', 'content-type': 'application/json'},
    body,
  }), env);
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
      const response = await request(path, body, method);
      assert.equal(response.status, 400, body);
      assert.deepEqual(await response.json(), {error: 'invalid_json'});
    }
    const response = await request(path, '{}', method);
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
  const response = await request('/api/creator/live/start', JSON.stringify({roomId: room.id}));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.roomId, room.id);
  assert.equal(data.ingest.streamKey, 'test-stream-key');
  const stale = await request('/api/creator/live/start', JSON.stringify({roomId: 'stale-room'}));
  assert.equal(stale.status, 404);
  assert.equal(provider.mock.callCount(), 1);
});

test('the account endpoint returns the current member and rejects a missing session', async () => {
  const signedIn = await request('/api/auth/me', undefined, 'GET');
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await signedIn.json(), {authenticated: true, user: {id: 'member', email: 'member@example.test', displayName: 'Member', role: 'member'}});
  const signedOut = await worker.fetch(new Request(origin + '/api/auth/me'), env);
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
    ...env,
    DB: {prepare: () => statement},
  });
  assert.equal(response.status, 200);
  assert.equal(random.mock.callCount(), 3);
  assert.match(emailText ?? '', /\b000007\b/);
});
