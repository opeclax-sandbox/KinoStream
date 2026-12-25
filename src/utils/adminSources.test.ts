import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADMIN_SOURCES,
  resolveAdminPosterUrl,
  resolveAdminPosterCandidates,
  normalizeAdminMetadata,
  resolveAdminPlaybackUrl,
  approveAllPendingSources,
  createDirectStreamSource,
  getApprovedMediaItems,
  parseAdminCandidateImport,
  probeDirectStreamUrl,
  removeAdminSource,
  setAdminSourceStatus,
  validateDirectStreamUrl,
} from './adminSources';

test('validateDirectStreamUrl accepts http/https streams and rejects invalid or unsafe URLs', () => {
  const ok = validateDirectStreamUrl('  https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');

  assert.equal(validateDirectStreamUrl('').valid, false);
  assert.equal(validateDirectStreamUrl('ftp://example.com/file.mp4').valid, false);
  assert.equal(validateDirectStreamUrl('not-a-url').valid, false);
  assert.equal(validateDirectStreamUrl('https://example.com/porn/video.m3u8').valid, false);
});

test('resolveAdminPosterUrl uses real HTTPS metadata posters or derives Cloudflare Stream thumbnail from its asset UID', () => {
  assert.equal(resolveAdminPosterUrl(
    {thumbnail_url: 'https://cdn.example.test/poster.jpg'},
    {poster_url: 'https://other.example.test/poster.jpg'},
  ), 'https://cdn.example.test/poster.jpg');
  assert.equal(resolveAdminPosterUrl(
    {stream_url: 'https://videodelivery.net/Abc12345/manifest/video.m3u8'},
    {},
  ), 'https://videodelivery.net/Abc12345/thumbnails/thumbnail.jpg?time=1s');
  assert.equal(resolveAdminPosterUrl(
    {stream_url: 'https://untrusted.example.test/Abc12345/manifest/video.m3u8'},
    {},
  ), '');
  assert.equal(resolveAdminPosterUrl({stream_url: 'https://videodelivery.net/bad/manifest.m3u8'}, {}), '');
});


test('normalizes metadata returned as JSON strings and resolves nested poster URL aliases', () => {
  const metadata = normalizeAdminMetadata(
    '{"metadata":"{\\"assets\\":{\\"poster\\":{\\"url\\":\\"https://cdn.example.test/nested-cover.jpg\\"}}}"}',
    '{"cover_url":"https://cdn.example.test/fallback-cover.jpg"}',
  );
  assert.equal(resolveAdminPosterUrl({}, metadata), 'https://cdn.example.test/nested-cover.jpg');
  assert.equal(resolveAdminPosterUrl(
    {},
    {images: [{type: 'poster', url: 'https://cdn.example.test/image-array.jpg'}]},
  ), 'https://cdn.example.test/image-array.jpg');
  assert.equal(resolveAdminPosterUrl(
    {source_url: 'https://videodelivery.net/Abc12345/manifest/video.m3u8'},
    {},
  ), 'https://videodelivery.net/Abc12345/thumbnails/thumbnail.jpg?time=1s');
});

test('resolveAdminPosterCandidates returns unique real poster fallbacks in priority order', () => {
  assert.deepEqual(resolveAdminPosterCandidates(
    {thumbnail_url: 'https://cdn.example.test/broken.jpg'},
    {
      assets: {poster: {url: 'https://cdn.example.test/working-poster.jpg'}},
      images: [{type: 'thumbnail', url: 'https://cdn.example.test/alternate.jpg'}],
    },
  ), [
    'https://cdn.example.test/broken.jpg',
    'https://cdn.example.test/alternate.jpg',
    'https://cdn.example.test/working-poster.jpg',
  ]);
});

test('resolveAdminPlaybackUrl prefers real HTTPS playback URLs and derives Cloudflare Stream HLS only from trusted provider metadata', () => {
  assert.equal(resolveAdminPlaybackUrl(
    {stream_url: 'https://cdn.example.test/video.m3u8', provider: 'partner'},
    {stream_uid: 'Abc12345'},
  ), 'https://cdn.example.test/video.m3u8');
  assert.equal(resolveAdminPlaybackUrl(
    {provider: 'cloudflare_stream'},
    {stream_uid: 'Abc12345'},
  ), 'https://videodelivery.net/Abc12345/manifest/video.m3u8');
  assert.equal(resolveAdminPlaybackUrl(
    {provider: 'partner'},
    {stream_uid: 'Abc12345'},
  ), '');
  assert.equal(resolveAdminPlaybackUrl(
    {provider: 'cloudflare_stream'},
    {stream_uid: 'bad'},
  ), '');
  assert.equal(resolveAdminPlaybackUrl(
    {sources: [{url: 'https://edge.example.test/master.m3u8'}]},
    {},
  ), 'https://edge.example.test/master.m3u8');
});

test('createDirectStreamSource builds record and blocks unsafe titles', () => {
  const created = createDirectStreamSource({
    title: 'Phim tài liệu thiên nhiên',
    streamUrl: 'https://example.com/doc.m3u8',
    category: 'documentary',
    status: 'approved',
  });
  assert.ok(created.record);
  assert.equal(created.record.status, 'approved');
  assert.equal(created.record.categoryLabel, 'Tài liệu');

  const blocked = createDirectStreamSource({
    title: 'nsfw stream',
    streamUrl: 'https://example.com/v.mp4',
  });
  assert.equal(blocked.record, undefined);
  assert.ok(blocked.error);
});

test('status transitions and approved catalog sync work accurately', () => {
  const initialApproved = getApprovedMediaItems(DEFAULT_ADMIN_SOURCES);
  assert.equal(initialApproved.length, 1);

  const afterApprove = setAdminSourceStatus(DEFAULT_ADMIN_SOURCES, 'admin-src-mux-demo', 'approved');
  assert.equal(getApprovedMediaItems(afterApprove).length, 2);

  const afterReject = setAdminSourceStatus(afterApprove, 'admin-src-mux-demo', 'rejected');
  assert.equal(getApprovedMediaItems(afterReject).length, 1);

  const afterAll = approveAllPendingSources(DEFAULT_ADMIN_SOURCES);
  assert.equal(getApprovedMediaItems(afterAll).length, DEFAULT_ADMIN_SOURCES.length);

  const afterRemove = removeAdminSource(afterAll, 'admin-src-mux-demo');
  assert.equal(afterRemove.length, DEFAULT_ADMIN_SOURCES.length - 1);
});

test('parseAdminCandidateImport parses safe JSON candidates and blocks unsafe entries', () => {
  const jsonPayload = JSON.stringify({
    items: [
      {
        id: 'safe-1',
        title: 'Hòa nhạc mùa thu',
        category: 'music',
        playback_url: 'https://example.com/concert.m3u8',
      },
      {
        id: 'pending-hidden-1',
        title: 'Nguồn chờ kiểm duyệt',
        category: 'documentary',
        manifest_url: 'https://example.com/pending-hidden.m3u8',
        rights_status: 'pending_review',
        publication_status: 'hidden',
      },
      {
        id: 'unsafe-1',
        title: 'nsfw clip',
        playback_url: 'https://example.com/bad.mp4',
      },
      {
        id: 'bad-url',
        title: 'Thiếu URL',
      },
    ],
  });

  const parsed = parseAdminCandidateImport(jsonPayload, 'partner.json');
  assert.equal(parsed.records.length, 3);
  assert.equal(parsed.records[0].status, 'pending');
  assert.equal(parsed.records[1].streamUrl, 'https://example.com/pending-hidden.m3u8');
  assert.equal(parsed.records[1].status, 'pending');
  assert.equal(parsed.records[2].title, 'Thiếu URL');
  assert.equal(parsed.records[2].streamUrl, '');
  assert.equal(parsed.records[2].status, 'pending');
  assert.equal(parsed.blockedCount, 1);
  assert.equal(parsed.invalidCount, 0);
});

test('parseAdminCandidateImport accepts manifest URLs and keeps candidates pending', () => {
  const parsed = parseAdminCandidateImport(JSON.stringify({items: [{
    id: 'manifest-only',
    title: 'Concert rehearsal',
    category: 'music',
    manifest_url: 'https://example.com/rehearsal.m3u8',
  }]}), 'partner.json');

  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].streamUrl, 'https://example.com/rehearsal.m3u8');
  assert.equal(parsed.records[0].status, 'pending');
});

test('probeDirectStreamUrl sends verified URLs to the Worker and blocks HTML sources with the server reason', async () => {
  let calls = 0;
  const htmlServer = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    assert.equal(String(input), '/api/admin/video-sources/validate');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), {url: 'https://cgicg24.com/video.m3u8'});
    return Response.json({
      valid: false,
      error: 'html_response',
      message: 'URL trả về trang HTML, không phải luồng video hoặc manifest HLS.',
    });
  }) as typeof fetch;

  const rejected = await probeDirectStreamUrl('  https://cgicg24.com/video.m3u8  ', {fetchImpl: htmlServer});
  assert.equal(rejected.valid, false);
  assert.equal(rejected.error, 'html_response');
  assert.match(rejected.message ?? '', /HTML/);

  const invalid = await probeDirectStreamUrl('not-a-url', {fetchImpl: htmlServer});
  assert.equal(invalid.valid, false);
  assert.equal(calls, 1);

  const okServer = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init?.body)), {url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'});
    return Response.json({valid: true, kind: 'hls', finalUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', status: 200});
  }) as typeof fetch;

  const accepted = await probeDirectStreamUrl('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', {fetchImpl: okServer});
  assert.deepEqual(accepted, {
    valid: true, kind: 'hls', finalUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', status: 200,
  });

  const expired = (async () => Response.json({error: 'unauthorized'}, {status: 401})) as typeof fetch;
  const unauthorized = await probeDirectStreamUrl('https://example.com/doc.m3u8', {fetchImpl: expired});
  assert.equal(unauthorized.valid, false);
  assert.equal(unauthorized.error, 'unauthorized');

  const offline = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
  const unavailable = await probeDirectStreamUrl('https://example.com/doc.m3u8', {fetchImpl: offline});
  assert.equal(unavailable.valid, false);
  assert.equal(unavailable.error, 'probe_unavailable');
});

test('parseAdminCandidateImport accepts metadata-only AppleCMS and HXX rows without inventing playback URLs', () => {
  const parsed = parseAdminCandidateImport(JSON.stringify({list: [
    {vod_id: 991, vod_name: 'Documentary from AppleCMS', type_name: 'Documentary', vod_pic: 'https://cdn.example.test/poster.jpg', vod_content: 'Imported metadata only'},
    {external_id: 'hxx-22', title: 'HXX catalog item', category_name: 'miscellaneous', poster_url: 'https://cdn.example.test/hxx.jpg'},
  ]}), 'clipviet.json');
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].id, 'admin-991');
  assert.equal(parsed.records[0].streamUrl, '');
  assert.equal(parsed.records[0].thumbnailUrl, 'https://cdn.example.test/poster.jpg');
  assert.equal(parsed.records[0].status, 'pending');
  assert.equal(parsed.records[1].id, 'admin-hxx-22');
  assert.equal(parsed.records[1].category, 'cinema');
  assert.equal(parsed.records[1].streamUrl, '');
  assert.equal(parsed.invalidCount, 0);
});

test('parseAdminCandidateImport normalizes nested data.items and keeps only real HTTPS media URLs', () => {
  const parsed = parseAdminCandidateImport(JSON.stringify({data: {items: [{
    id: 'nested-1', name: 'Nested source', type_name: 'Music',
    video_url: 'http://insecure.example.test/track.mp4',
    thumbnail_url: 'https://cdn.example.test/track.jpg',
  }]}}), 'provider.json');
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].streamUrl, '');
  assert.equal(parsed.records[0].thumbnailUrl, 'https://cdn.example.test/track.jpg');
  assert.equal(parsed.records[0].status, 'pending');
});
