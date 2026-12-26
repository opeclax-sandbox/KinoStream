import {expect, test} from '@playwright/test';

test('admin approval uses the inline manual panel and persists rights before review', async ({page}) => {
  let status = 'pending_review';
  const writes: string[] = [];

  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/poster**', route => route.fulfill({status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0l8AAAAASUVORK5CYII=', 'base64')}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {
      total: 1,
      items: [{
        id: 'approval-ui-vod-1',
        title: 'Preview VOD approval test',
        provider: 'kinostream',
        status,
        stream_url: 'https://media.example.test/video.mp4',
        thumbnail_url: 'https://images.example.test/poster.jpg',
        metadata: {},
      }],
    },
  }));
  await page.route('**/api/admin/video-sources/approval-ui-vod-1**', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    writes.push(method + ' ' + url.pathname);
    if (method === 'PATCH' && url.pathname.endsWith('/rights')) {
      return route.fulfill({json: {ok: true, rights_status: 'verified'}});
    }
    if (method === 'PATCH' && url.pathname.endsWith('/review')) {
      status = 'approved';
      return route.fulfill({json: {ok: true, status: 'approved'}});
    }
    if (method === 'PATCH') return route.fulfill({json: {ok: true, updated: true}});
    return route.fulfill({status: 404, json: {error: 'not_found'}});
  });

  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.getByText('Preview VOD approval test')).toBeVisible();

  await page.getByRole('button', {name: /Mở duyệt thủ công Preview VOD approval test/}).click();
  const reviewPanel = page.getByRole('region', {name: 'Duyệt thủ công Preview VOD approval test'});
  await expect(reviewPanel).toBeVisible();

  const checks = reviewPanel.getByRole('checkbox');
  await expect(checks).toHaveCount(4);
  const confirm = reviewPanel.getByRole('button', {name: 'XÁC NHẬN DUYỆT VIDEO'});
  await expect(confirm).toBeDisabled();
  for (let i = 0; i < 4; i += 1) await checks.nth(i).check();
  await expect(confirm).toBeEnabled();
  await confirm.click();

  await expect(reviewPanel).toHaveCount(0);
  await expect(page.getByText('Đã duyệt', {exact: true}).first()).toBeVisible();
  expect(writes).toEqual([
    'PATCH /api/admin/video-sources/approval-ui-vod-1/rights',
    'PATCH /api/admin/video-sources/approval-ui-vod-1/review',
  ]);
});


test('review cards have no per-video checkboxes or individual approval controls', async ({page}) => {
  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {total: 1, items: [{
      id: 'one-card-only', title: 'One bulk-only VOD', provider: 'kinostream',
      status: 'pending_review', stream_url: 'https://media.example.test/one.mp4',
      thumbnail_url: 'https://images.example.test/one.jpg', metadata: {},
    }]},
  }));
  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  const card = page.locator('article').filter({hasText: 'One bulk-only VOD'});
  await expect(card).toBeVisible();
  await expect(card.getByRole('checkbox')).toHaveCount(0);
  await expect(card.getByRole('button', {name: /Mở duyệt thủ công|Xác minh & công khai|Phê duyệt/})).toHaveCount(0);
  await expect(page.getByRole('checkbox', {name: /Chọn tất cả video cần xác minh/})).toBeVisible();
});

test('bulk approval requires one batch attestation, not per-video checkboxes', async ({page}) => {
  const writes: string[] = [];
  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {total: 2, items: ['one', 'two'].map(id => ({
      id: 'bulk-' + id, title: 'Bulk VOD ' + id, provider: 'kinostream',
      status: 'pending_review', stream_url: 'https://media.example.test/' + id + '.mp4',
      thumbnail_url: 'https://images.example.test/' + id + '.jpg', metadata: {},
    }))},
  }));
  await page.route('**/api/admin/video-sources/bulk-**', async route => {
    const url = new URL(route.request().url());
    writes.push(route.request().method() + ' ' + url.pathname);
    if (url.pathname.endsWith('/rights')) return route.fulfill({json: {ok: true}});
    if (url.pathname.endsWith('/review')) return route.fulfill({json: {ok: true, status: 'approved'}});
    return route.fulfill({json: {ok: true}});
  });

  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.getByText('Bulk VOD one')).toBeVisible();
  await expect(page.getByText(/Cách bổ sung:/).first()).toBeVisible();
  await page.getByRole('checkbox', {name: /Chọn tất cả video cần xác minh/}).check();
  await page.getByRole('button', {name: 'XÁC NHẬN VÀ DUYỆT CẢ LÔ'}).click();
  await expect.poll(() => writes.length).toBe(4);
  expect(writes.filter(path => path.endsWith('/rights'))).toHaveLength(2);
  expect(writes.filter(path => path.endsWith('/review'))).toHaveLength(2);
});
