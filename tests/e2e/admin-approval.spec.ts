import {expect, test} from '@playwright/test';

const verifiedMetadata = {
  rights_status: 'verified',
  publication_status: 'public',
  distribution_rights_verified: true,
  age_verified: true,
  consent_verified: true,
  verification_method: 'server_evidence_verifier',
  verification_attestation_id: 'attestation-preview-1',
  distribution_evidence_ref: 'https://rights-registry.org/licenses/LIC-2026-001',
  age_evidence_ref: 'https://age-verification.org/records/AV-2026-001',
  consent_evidence_ref: 'https://consent-registry.org/records/CR-2026-001',
  rights_holder: 'Documentary Rights Holder Ltd',
  license_reference: 'LIC-2026-001',
  safety_review_note: 'Reviewed source and documentary evidence; no safety concerns identified.',
  valid_until: '2099-12-31T00:00:00.000Z',
  safety_status: 'SAFE',
};

test('review cards collect four evidence attestations but keep approval bulk-only', async ({page}) => {
  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {total: 1, items: [{
      id: 'one-card-only', title: 'One bulk-only VOD', provider: 'kinostream',
      status: 'pending_review', source_url: 'https://origin.example.test/source-item',
      stream_url: 'https://media.example.test/one.mp4',
      thumbnail_url: 'https://images.example.test/one.jpg', metadata: {},
    }]},
  }));
  await page.route('**/api/admin/video-sources/one-card-only/review', route => route.fulfill({
    json: {ok: true, request_created: true, notification_sent: false, delivery_status: 'awaiting_contact'},
  }));
  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  const card = page.locator('article').filter({hasText: 'One bulk-only VOD'});
  await expect(card).toBeVisible();
  await expect(card.getByRole('checkbox')).toHaveCount(4);
  await expect(card.getByRole('button', {name: /Mở duyệt thủ công|Xác minh & công khai|Phê duyệt/})).toHaveCount(0);
  await expect(page.getByRole('checkbox', {name: /Chọn tất cả video cần xác minh/})).toBeVisible();
  await expect(card.getByText(/Cách bổ sung:/).first()).toBeVisible();
  await expect(page.locator('#playback-url-one-card-only')).toHaveValue('https://media.example.test/one.mp4');
  await expect(page.locator('#poster-url-one-card-only')).toBeVisible();
  await expect(card.getByText('Hồ sơ 3 xác nhận bắt buộc')).toBeVisible();
  await expect(card.getByText('Chủ thể nắm giữ quyền phân phối')).toBeVisible();
  await expect(card.getByText('Mã giấy phép / hợp đồng phân phối')).toBeVisible();
  await expect(card.getByText('Xác nhận an toàn nội dung').first()).toBeVisible();
  await page.getByRole('checkbox', {name: /Chọn tất cả video cần xác minh/}).check();
  await expect(page.getByRole('button', {name: 'CHƯA CÓ VIDEO ĐỦ ĐIỀU KIỆN'})).toBeDisabled();
  await page.locator('#admin-source-search').fill('source-item');
  await expect(card).toBeVisible();
});

test('bulk approval approves eligible VODs and automatically requests missing evidence for blocked VODs', async ({page}) => {
  const bulkWrites: Array<{method: string; path: string; body: any}> = [];
  const remediationWrites: Array<{method: string; path: string; body: any}> = [];
  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {total: 2, items: [
      {
        id: 'bulk-ready', title: 'Bulk VOD ready', provider: 'kinostream',
        status: 'pending_review', stream_url: 'https://media.example.test/ready.mp4',
        thumbnail_url: 'https://images.example.test/ready.jpg', metadata: verifiedMetadata,
      },
      {
        id: 'bulk-blocked', title: 'Bulk VOD blocked', provider: 'kinostream',
        status: 'pending_review', stream_url: 'https://media.example.test/blocked.mp4',
        thumbnail_url: 'https://images.example.test/blocked.jpg', metadata: {},
      },
    ]},
  }));
  await page.route('**/api/admin/video-sources/bulk-blocked/review', async route => {
    remediationWrites.push({
      method: route.request().method(),
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({json: {
      ok: true, request_created: true, notification_sent: false, delivery_status: 'awaiting_contact',
    }});
  });
  await page.route('**/api/admin/video-sources/review-bulk', async route => {
    bulkWrites.push({
      method: route.request().method(),
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({json: {ok: true, action: 'approve', applied: 1}});
  });

  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.getByText('Bulk VOD ready')).toBeVisible();
  await expect(page.getByText('Bulk VOD blocked')).toBeVisible();
  await expect(page.getByText(/Cách bổ sung:/).first()).toBeVisible();
  await expect.poll(() => remediationWrites.length).toBe(1);
  await expect(page.getByText(/chưa có địa chỉ Telegram của người phụ trách/)).toBeVisible();

  await page.getByRole('checkbox', {name: /Chọn tất cả video cần xác minh/}).check();
  await page.getByRole('button', {name: 'KIỂM TRA VÀ DUYỆT VIDEO ĐỦ ĐIỀU KIỆN'}).click();

  await expect.poll(() => bulkWrites.length).toBe(1);
  expect(bulkWrites[0].method).toBe('POST');
  expect(bulkWrites[0].body.action).toBe('approve');
  expect(bulkWrites[0].body.source_ids).toEqual(['bulk-ready']);
  expect('manual_attestation' in bulkWrites[0].body).toBe(false);
  expect(remediationWrites[0].body.action).toBe('request_changes');
  expect(remediationWrites[0].body.reason).toContain('Thiếu xác minh quyền phân phối');
});
