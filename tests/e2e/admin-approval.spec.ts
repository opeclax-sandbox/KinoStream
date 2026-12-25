import {expect, test} from '@playwright/test';

test('admin approval uses a tappable in-app dialog and confirms one VOD record', async ({page}) => {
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

  await page.getByRole('button', {name: /Mở xác nhận phê duyệt Preview VOD approval test/}).click();
  const dialog = page.getByRole('dialog', {name: 'Xác nhận phê duyệt video'});
  await expect(dialog).toBeVisible();

  const evidenceInputs = dialog.locator('input[type="url"]');
  await expect(evidenceInputs).toHaveCount(3);
  await evidenceInputs.nth(0).fill('https://evidence.example.test/distribution');
  await evidenceInputs.nth(1).fill('https://evidence.example.test/age');
  await evidenceInputs.nth(2).fill('https://evidence.example.test/consent');

  const checks = dialog.getByRole('checkbox');
  await expect(checks).toHaveCount(4);
  for (let i = 0; i < 4; i += 1) await checks.nth(i).check();

  const confirm = dialog.getByRole('button', {name: 'XÁC NHẬN PHÊ DUYỆT VIDEO'});
  await expect(confirm).toBeEnabled();
  await confirm.click();

  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Đã duyệt', {exact: true}).first()).toBeVisible();
  expect(writes).toContain('PATCH /api/admin/video-sources/approval-ui-vod-1/rights');
  expect(writes).toContain('PATCH /api/admin/video-sources/approval-ui-vod-1/review');
});
