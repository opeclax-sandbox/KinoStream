import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADMIN_SOURCES,
  approveAllPendingSources,
  createDirectStreamSource,
  getApprovedMediaItems,
  parseAdminCandidateImport,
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

test('parseAdminCandidateImport parses safe JSON/M3U candidates and blocks unsafe entries', () => {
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
    manifest_url: 'https://example.com/rehearsal.m3u8',
  }]}), 'partner.json');

  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].streamUrl, 'https://example.com/rehearsal.m3u8');
  assert.equal(parsed.records[0].status, 'pending');
});

test('parseAdminCandidateImport rejects raw source lists and recruitment spreadsheets', () => {
  const csv = 'title,url\\nExample,https://example.com/video.mp4';
  const txt = 'https://example.com/watch?id=123';
  const xlsxPlaceholder = 'PK\\u0003\\u0004binary workbook payload';

  assert.throws(() => parseAdminCandidateImport(csv, 'nguon-video-51fuli-Csn.csv'), /CSV\/Excel/);
  assert.throws(() => parseAdminCandidateImport(txt, 'nguon-video-51fuli-Csn.txt'), /Tệp TXT/);
  assert.throws(() => parseAdminCandidateImport(xlsxPlaceholder, '最新原创岗位合集.xlsx'), /CSV\/Excel/);
});

