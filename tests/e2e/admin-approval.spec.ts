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

  const reviewPanel = page.getByRole('region', {name: 'Duyệt thủ công Preview VOD approval test'});
  await expect(reviewPanel).toBeVisible();

  const checks = reviewPanel.getByRole('checkbox');
  await expect(checks).toHaveCount(4);
  const confirm = reviewPanel.getByRole('button', {name: 'PHÊ DUYỆT VIDEO'});
  await expect(confirm).toBeEnabled();
  await confirm.tap();
  await expect(reviewPanel.getByRole('alert')).toContainText('Hãy tích đủ bốn xác nhận kiểm duyệt');
  for (let i = 0; i < 4; i += 1) await checks.nth(i).check();
  await confirm.scrollIntoViewIfNeeded();
  const hitTarget = await confirm.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    const x = Math.max(0, Math.min(window.innerWidth - 1, rect.left + rect.width / 2));
    const y = Math.max(0, Math.min(window.innerHeight - 1, rect.top + rect.height / 2));
    const stack = document.elementsFromPoint(x, y).slice(0, 6).map((node) => {
      const element = node as HTMLElement;
      return element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') +
        (typeof element.className === 'string' && element.className ? '.' + element.className.trim().replace(/\\s+/g, '.') : '');
    });
    return {insideViewport: rect.bottom > 0 && rect.top < window.innerHeight, receivesTap: Boolean(stack.length && button.contains(document.elementFromPoint(x, y))), stack};
  });
  expect(hitTarget.insideViewport, JSON.stringify(hitTarget)).toBe(true);
  expect(hitTarget.receivesTap, JSON.stringify(hitTarget)).toBe(true);
  await confirm.tap();

  await expect(reviewPanel).toHaveCount(0);
  await expect(page.getByText('Đã duyệt', {exact: true}).first()).toBeVisible();
  // The initial catalog load may asynchronously persist a resolved poster or
  // playback URL. Assert the approval contract independently: rights must be
  // recorded before the final review action.
  expect(writes.filter((entry) => entry.endsWith('/rights') || entry.endsWith('/review'))).toEqual([
    'PATCH /api/admin/video-sources/approval-ui-vod-1/rights',
    'PATCH /api/admin/video-sources/approval-ui-vod-1/review',
  ]);
});


test('manual approval publishes metadata-only VOD cards without inventing playback or poster URLs', async ({page}) => {
  let status = 'pending_review';
  const writes: string[] = [];
  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {total: 1, items: [{
      id: 'approval-ui-metadata-only', title: 'Preview VOD metadata-only test',
      provider: 'kinostream', status, stream_url: '', thumbnail_url: '', metadata: {},
    }]},
  }));
  await page.route('**/api/admin/video-sources/approval-ui-metadata-only**', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    writes.push(method + ' ' + url.pathname);
    if (method === 'PATCH' && url.pathname.endsWith('/rights')) return route.fulfill({json: {ok: true}});
    if (method === 'PATCH' && url.pathname.endsWith('/review')) {
      status = 'approved';
      return route.fulfill({json: {ok: true, status: 'approved'}});
    }
    return route.fulfill({status: 400, json: {error: 'unexpected_write'}});
  });

  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.getByText('Preview VOD metadata-only test')).toBeVisible();
  const reviewPanel = page.getByRole('region', {name: 'Duyệt thủ công Preview VOD metadata-only test'});
  await expect(reviewPanel).toBeVisible();
  const checks = reviewPanel.getByRole('checkbox');
  await expect(checks).toHaveCount(4);
  for (let i = 0; i < 4; i += 1) await checks.nth(i).check();
  const confirm = reviewPanel.getByRole('button', {name: 'PHÊ DUYỆT VIDEO'});
  await expect(confirm).toBeEnabled();
  await confirm.tap();

  await expect(reviewPanel).toHaveCount(0);
  await expect(page.getByText('Đã duyệt', {exact: true}).first()).toBeVisible();
  expect(writes.filter((entry) => entry.endsWith('/rights') || entry.endsWith('/review'))).toEqual([
    'PATCH /api/admin/video-sources/approval-ui-metadata-only/rights',
    'PATCH /api/admin/video-sources/approval-ui-metadata-only/review',
  ]);
  expect(writes.some((entry) => entry.includes('/approval-ui-metadata-only') && !entry.endsWith('/rights') && !entry.endsWith('/review'))).toBe(false);
});


test('bulk approval sends checked sources to the atomic backend endpoint and trusts its applied count', async ({page}) => {
  const statuses = new Map([['bulk-vod-1', 'pending_review'], ['bulk-vod-2', 'pending_review']]);
  const bulkCalls: Array<{ids: string[]; attestation: Record<string, boolean>}> = [];
  await page.route('**/api/session', route => route.fulfill({json: {authenticated: false, configured: true}}));
  await page.route('**/api/session/login', route => route.fulfill({json: {authenticated: true}}));
  await page.route('**/api/admin/video-sources/audit', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/admin/video-sources?**', route => route.fulfill({
    json: {total: 2, items: [...statuses].map(([id, status]) => ({
      id, title: id === 'bulk-vod-1' ? 'Bulk VOD one' : 'Bulk VOD two',
      provider: 'kinostream', status, stream_url: '', thumbnail_url: '', metadata: {},
    }))},
  }));
  await page.route('**/api/admin/video-sources/review-bulk', async route => {
    const body = route.request().postDataJSON();
    bulkCalls.push({ids: body.source_ids, attestation: body.manual_attestation});
    for (const id of body.source_ids) statuses.set(id, 'approved');
    return route.fulfill({json: {ok: true, action: 'approve', applied: body.source_ids.length, status: 'approved'}});
  });

  await page.goto('/admin.html');
  await page.locator('#hgxxx-admin-password').fill('preview-test-password');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.getByText('Bulk VOD one')).toBeVisible();
  const bulkPanel = page.getByRole('region', {name: 'Chọn và duyệt hàng loạt'});
  await bulkPanel.getByText('Chọn tất cả video đang chờ (2)').click();
  const checks = bulkPanel.getByRole('checkbox');
  await expect(checks).toHaveCount(5);
  for (let i = 1; i < 5; i += 1) await checks.nth(i).check();
  await bulkPanel.getByRole('button', {name: 'PHÊ DUYỆT VIDEO ĐÃ CHỌN'}).tap();

  await expect.poll(() => bulkCalls.length).toBe(1);
  expect(bulkCalls[0].ids.sort()).toEqual(['bulk-vod-1', 'bulk-vod-2']);
  expect(bulkCalls[0].attestation).toEqual({
    distribution_rights: true, adult_age: true, informed_consent: true, content_safety: true,
  });
  await expect(page.getByText('Đã duyệt', {exact: true}).first()).toBeVisible();
  await expect(bulkPanel.getByText('Đã chọn 0 video chờ duyệt.')).toBeVisible();
});
