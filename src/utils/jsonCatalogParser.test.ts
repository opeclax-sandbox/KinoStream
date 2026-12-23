import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_PENDING_REVIEW_JSON_CATALOG,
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
        distribution_rights_verified: true,
        age_verified: true,
        consent_verified: true,
        distribution_evidence_ref: 'test:license',
        age_evidence_ref: 'test:age',
        consent_evidence_ref: 'test:consent',
        valid_until: '2099-12-31T23:59:59.000Z',
        verification_method: 'server_evidence_verifier',
        verification_attestation_id: 'test-attestation:approved',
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
        category: 'cinema',
        rights_status: 'approved',
        publication_status: 'published',
        distribution_rights_verified: true,
        age_verified: true,
        consent_verified: true,
        distribution_evidence_ref: 'test:license',
        age_evidence_ref: 'test:age',
        consent_evidence_ref: 'test:consent',
        valid_until: '2099-12-31T23:59:59.000Z',
        verification_method: 'server_evidence_verifier',
        verification_attestation_id: 'test-attestation:approved',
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

test('parseCompliantJsonCatalog keeps the sample catalog pending until real evidence is verified', () => {
  const result = parseCompliantJsonCatalog(JSON.stringify(SAMPLE_PENDING_REVIEW_JSON_CATALOG));
  assert.equal(result.items.length, 0);
  assert.equal(result.skippedUnapproved, 2);
  assert.equal(result.skippedUnsafe, 0);
  assert.equal(result.skippedInvalid, 0);
});

test('parseCompliantJsonCatalog throws readable error on malformed JSON', () => {
  assert.throws(() => parseCompliantJsonCatalog('{bad json'), /không đúng cú pháp/);
});

test('parseCompliantJsonCatalog rejects missing approval, evidence and unknown categories', () => {
  const result = parseCompliantJsonCatalog(JSON.stringify({items: [
    {id: 'missing-status', title: 'Missing status', category: 'cinema'},
    {id: 'missing-evidence', title: 'Missing evidence', category: 'cinema', rights_status: 'approved', publication_status: 'published'},
    {id: 'unknown-category', title: 'Unknown category', category: 'misc', rights_status: 'approved', publication_status: 'published',
      distribution_rights_verified: true, age_verified: true, consent_verified: true,
      distribution_evidence_ref: 'test:license', age_evidence_ref: 'test:age', consent_evidence_ref: 'test:consent',
      valid_until: '2099-12-31T23:59:59.000Z'},
  ]}));
  assert.equal(result.items.length, 0);
  assert.equal(result.skippedUnapproved, 3);
});

test('parseCompliantJsonCatalog blocks child sexual-safety signals before public catalog output', () => {
  const result = parseCompliantJsonCatalog(JSON.stringify({items: [{
    id: 'child-safety-review',
    title: 'Documentary metadata',
    description: 'Minor sexual exploitation allegation requiring urgent human review',
    category: 'documentary',
    rights_status: 'approved',
    publication_status: 'published',
    distribution_rights_verified: true,
    age_verified: true,
    consent_verified: true,
    distribution_evidence_ref: 'test:license',
    age_evidence_ref: 'test:age',
    consent_evidence_ref: 'test:consent',
    valid_until: '2099-12-31T23:59:59.000Z',
        verification_method: 'server_evidence_verifier',
        verification_attestation_id: 'test-attestation:approved',
  }]}));
  assert.equal(result.items.length, 0);
  assert.equal(result.skippedUnsafe, 1);
});
