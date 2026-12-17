import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_COMPLIANT_JSON_CATALOG,
  parseCompliantJsonCatalog,
} from './jsonCatalogParser';

test('parseCompliantJsonCatalog imports approved SFW items and skips unapproved or unsafe entries', () => {
  const payload = JSON.stringify({
    items: [
      {
        id: 'ok-1',
        title: 'Phóng Sự Kiến Trúc Gỗ Cổ',
        category: 'culture',
        durationSec: 640,
        rights_status: 'approved',
        publication_status: 'published',
        playback_url: 'https://example.com/stream.m3u8',
      },
      {
        id: 'pending-1',
        title: 'Video Chưa Duyệt',
        rights_status: 'pending_review',
        publication_status: 'hidden',
      },
      {
        id: 'unsafe-1',
        title: 'Explicit xxx porn video',
        rights_status: 'approved',
        publication_status: 'published',
      },
      {
        id: 'invalid-1',
      },
    ],
  });

  const result = parseCompliantJsonCatalog(payload);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 'ok-1');
  assert.equal(result.items[0].categoryLabel, 'Văn hóa');
  assert.equal(result.items[0].streamUrl, 'https://example.com/stream.m3u8');
  assert.equal(result.skippedUnapproved, 1);
  assert.equal(result.skippedUnsafe, 1);
  assert.equal(result.skippedInvalid, 1);
});

test('parseCompliantJsonCatalog parses SAMPLE_COMPLIANT_JSON_CATALOG cleanly', () => {
  const result = parseCompliantJsonCatalog(JSON.stringify(SAMPLE_COMPLIANT_JSON_CATALOG));
  assert.equal(result.items.length, 2);
  assert.equal(result.skippedUnapproved, 0);
  assert.equal(result.skippedUnsafe, 0);
  assert.equal(result.skippedInvalid, 0);
});

test('parseCompliantJsonCatalog throws readable error on malformed JSON', () => {
  assert.throws(() => parseCompliantJsonCatalog('{bad json'), /không đúng cú pháp/);
});
