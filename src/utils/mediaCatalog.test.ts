import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEDIA_CATALOG,
  filterAndSortMedia,
  isLiveMediaRecord,
  formatCompactViews,
  formatDuration,
  formatSharePayload,
  getMediaThumbnail,
  toggleSavedId,
} from './mediaCatalog';
import {resolveAppUrl} from './assetUrl';

test('formatDuration formats mm:ss and hh:mm:ss accurately', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(1455), '24:15');
  assert.equal(formatDuration(3661), '1:01:01');
});

test('formatCompactViews formats thousands and millions cleanly', () => {
  assert.equal(formatCompactViews(850), '850 lượt xem');
  assert.equal(formatCompactViews(42300), '42.3K lượt xem');
  assert.equal(formatCompactViews(1200000), '1.2M lượt xem');
});

test('filterAndSortMedia filters by category, search query, and saved IDs', () => {
  const cinemaItems = filterAndSortMedia(MEDIA_CATALOG, {
    category: 'cinema',
    query: '',
    sort: 'featured',
  });
  assert.equal(cinemaItems.length, 1);
  assert.equal(cinemaItems[0].id, 'tokyo-lantern-rain');

  const queryItems = filterAndSortMedia(MEDIA_CATALOG, {
    category: 'all',
    query: 'bắc âu',
    sort: 'featured',
  });
  assert.equal(queryItems.length, 1);
  assert.equal(queryItems[0].id, 'nordic-fjord-voyage');

  const savedItems = filterAndSortMedia(MEDIA_CATALOG, {
    category: 'all',
    query: '',
    sort: 'views',
    onlySavedIds: ['analog-studio-session', 'tokyo-lantern-rain'],
  });
  assert.equal(savedItems.length, 2);
  assert.equal(savedItems[0].id, 'tokyo-lantern-rain');
});

test('toggleSavedId adds and removes IDs without duplicates', () => {
  const afterAdd = toggleSavedId([], 'tokyo-lantern-rain');
  assert.deepEqual(afterAdd, ['tokyo-lantern-rain']);

  const afterSecondAdd = toggleSavedId(afterAdd, 'nordic-fjord-voyage');
  assert.deepEqual(afterSecondAdd, ['nordic-fjord-voyage', 'tokyo-lantern-rain']);

  const afterRemove = toggleSavedId(afterSecondAdd, 'tokyo-lantern-rain');
  assert.deepEqual(afterRemove, ['nordic-fjord-voyage']);
});

test('formatSharePayload normalizes invite code and includes video id when present', () => {
  const globalShare = formatSharePayload(' kino-8829 ');
  assert.equal(globalShare.code, 'KINO-8829');
  assert.equal(globalShare.url, 'https://kinostream.app/watch?ref=KINO-8829');

  const videoShare = formatSharePayload('kino-8829', 'tokyo-lantern-rain');
  assert.equal(videoShare.url, 'https://kinostream.app/watch/tokyo-lantern-rain?ref=KINO-8829');
});

test('resolveAppUrl prefixes root-relative paths with GitHub Pages base path cleanly', () => {
  assert.equal(resolveAppUrl('/admin.html', '/'), '/admin.html');
  assert.equal(resolveAppUrl('/admin.html', '/KinoStream/'), '/KinoStream/admin.html');
  assert.equal(resolveAppUrl('/', '/KinoStream'), '/KinoStream/');
  assert.equal(
    resolveAppUrl('/assets/aistudio/playlist_cd52d4d2.m3u', '/KinoStream/'),
    '/KinoStream/assets/aistudio/playlist_cd52d4d2.m3u'
  );
  assert.equal(resolveAppUrl('https://example.com/live.m3u8', '/KinoStream/'), 'https://example.com/live.m3u8');
});

test('live stream records are rejected from the VOD catalog even when API flags vary', () => {
  for (const record of [
    {is_live: 1},
    {isLive: true},
    {media_type: 'live'},
    {type: 'live_stream'},
    {stream_type: 'live'},
    {category: 'Telegram Live'},
    {status: 'LIVE'},
  ]) {
    assert.equal(isLiveMediaRecord(record), true, JSON.stringify(record));
  }

  assert.equal(isLiveMediaRecord({media_type: 'video', stream_type: 'hls', category: 'cinema'}), false);
  assert.equal(isLiveMediaRecord({title: 'Phim tài liệu', category: 'documentary'}), false);
});


test('live records are also excluded when live markers are nested in provider metadata', () => {
  assert.equal(isLiveMediaRecord({metadata: {is_live: true}}), true);
  assert.equal(isLiveMediaRecord({metadata_json: JSON.stringify({stream_type: 'live_stream'})}), true);
  assert.equal(isLiveMediaRecord({live_status: 'on-air'}), true);
  assert.equal(isLiveMediaRecord({metadata: {type: 'streaming'}}), true);
  assert.equal(isLiveMediaRecord({metadata: {media_type: 'video', stream_type: 'hls'}}), false);
});

test('getMediaThumbnail normalizes common provider cover fields without inventing image URLs', () => {
  assert.equal(getMediaThumbnail({thumbnail_url: 'https://cdn.example.test/a.jpg'}), 'https://cdn.example.test/a.jpg');
  assert.equal(getMediaThumbnail({coverImageUrl: 'https://cdn.example.test/b.webp'}), 'https://cdn.example.test/b.webp');
  assert.equal(getMediaThumbnail({metadata: {poster_image_url: 'https://cdn.example.test/c.jpg'}}), 'https://cdn.example.test/c.jpg');
  assert.equal(getMediaThumbnail({metadata_json: JSON.stringify({artworkUrl: 'https://cdn.example.test/d.png'})}), 'https://cdn.example.test/d.png');
  assert.equal(getMediaThumbnail({thumbnail_url: '/relative/poster.jpg', poster_url: 'http://insecure.test/poster.jpg'}), null);
});
