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

test('playback_url is canonical, signed HTTPS playback is accepted, and landing-page URLs are never used as VOD', () => {
  assert.equal(resolveAdminPlaybackUrl(
    {playback_url: 'https://media.example.test/signed-token?expires=2099'},
    {},
  ), 'https://media.example.test/signed-token?expires=2099');
  assert.equal(resolveAdminPlaybackUrl(
    {source_url: 'https://gaosthkky.com/game/detail/285?channel=spj1039'},
    {},
  ), '');
  assert.equal(resolveAdminPlaybackUrl(
    {source_url: 'https://cdn.example.test/video.mp4?token=temporary'},
    {},
  ), 'https://cdn.example.test/video.mp4?token=temporary');
  assert.equal(resolveAdminPlaybackUrl(
    {source_url: 'https://example.test/download/app'},
    {},
  ), '');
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
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].status, 'pending');
  assert.equal(parsed.records[1].streamUrl, 'https://example.com/pending-hidden.m3u8');
  assert.equal(parsed.records[1].status, 'pending');
  assert.equal(parsed.blockedCount, 1);
  assert.equal(parsed.invalidCount, 1);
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

test('parseAdminCandidateImport safely filters Csn CSV and still rejects raw TXT and Excel', () => {
  const csv = 'Mục,Tiêu đề,URL gốc,Link phát trực tiếp\\n1,Landing page,https://example.test/watch,\\n2,Video thật,https://example.test/page,https://cdn.example.test/video.mp4';
  const txt = 'https://example.com/watch?id=123';
  const xlsxPlaceholder = 'PK\\u0003\\u0004binary workbook payload';

  const parsed = parseAdminCandidateImport(csv, 'nguon-video-51fuli-Csn.csv');
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].title, 'Video thật');
  assert.equal(parsed.records[0].streamUrl, 'https://cdn.example.test/video.mp4');
  assert.equal(parsed.records[0].sourcePageUrl, 'https://example.test/page');
  assert.equal(parsed.records[0].status, 'pending');
  assert.equal(parsed.invalidCount, 1);
  assert.throws(() => parseAdminCandidateImport(txt, 'nguon-video-51fuli-Csn.txt'), /Tệp TXT/);
  assert.throws(() => parseAdminCandidateImport(xlsxPlaceholder, '最新原创岗位合集.xlsx'), /Excel/);
});

test('parseAdminCandidateImport ignores Csn landing pages and imports only direct HTTPS media URLs', () => {
  const csv = [
    'Mục,Nhóm,Tiêu đề,Mô tả,URL gốc,URL cuối,HTTP,Tiêu đề trang,Link phát trực tiếp',
    '1,,Landing A,,https://source.example/a,https://source.example/a,200,Loading...,',
    '2,,Clip thật,,https://source.example/game/2,https://source.example/game/2,200,Game page,https://cdn.example.test/assets/clip.mp4',
  ].join('\\n');
  const parsed = parseAdminCandidateImport(csv, 'nguon-video-51fuli-Csn.csv');
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].streamUrl, 'https://cdn.example.test/assets/clip.mp4');
  assert.equal(parsed.records[0].sourcePageUrl, 'https://source.example/game/2');
  assert.equal(parsed.records[0].status, 'pending');
  assert.equal(parsed.invalidCount, 1);
});
