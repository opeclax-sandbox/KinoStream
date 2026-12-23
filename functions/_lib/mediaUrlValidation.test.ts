import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMediaUrl} from './mediaUrlValidation';

test('rejects an HTML page after a redirect instead of accepting it as HLS', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    if (calls === 1) return new Response(null, {status: 302, headers: {location: 'https://cdn.example.test/live.m3u8'}});
    return new Response('<html>redirect page</html>', {status: 200, headers: {'content-type': 'text/html'}});
  });
  const result = await validateMediaUrl('https://origin.example.test/live.m3u8');
  assert.equal(result.valid, false);
  assert.match(result.error || '', /HTML/);
  assert.equal(calls, 2);
});

test('accepts a valid HLS manifest', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:5,\nsegment.ts\n', {
      status: 206, headers: {'content-type': 'application/vnd.apple.mpegurl'},
    }),
  );
  const result = await validateMediaUrl('https://media.example.test/master.m3u8');
  assert.equal(result.valid, true);
  assert.equal(result.kind, 'hls');
});

test('accepts an MP4 response with a valid ftyp signature', async (t) => {
  const bytes = new Uint8Array(16);
  bytes.set([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(bytes, {status: 206, headers: {'content-type': 'video/mp4'}}),
  );
  const result = await validateMediaUrl('https://media.example.test/movie.mp4');
  assert.equal(result.valid, true);
  assert.equal(result.kind, 'mp4');
});

test('rejects an unreachable media URL', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('network down'); });
  const result = await validateMediaUrl('https://media.example.test/movie.mp4');
  assert.equal(result.valid, false);
  assert.match(result.error || '', /Không thể truy cập/);
});

test('rejects a non-media URL before making a network request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null));
  const result = await validateMediaUrl('https://media.example.test/');
  assert.equal(result.valid, false);
  assert.equal(fetch.mock.callCount(), 0);
});
