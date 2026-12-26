import {expect, test} from '@playwright/test';

test('mobile age gate requires an explicit confirmation', async ({page}) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog', {name: 'Chỉ dành cho người trưởng thành'});
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole('button', {name: 'XÁC NHẬN VÀ TIẾP TỤC'});
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('checkbox', {name: 'Tôi xác nhận mình đã đủ 18 tuổi.'}).check();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', {name: 'Mở menu'})).toBeVisible();
});

test('mobile catalog shows Storage library records but blocks unverified playback', async ({page}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('vitamin_age_gate_v1', 'accepted');
  });
  await page.route('**/api/video-catalog**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        total: 2,
        has_more: false,
        items: [
          {
            id: 'storage:unverified-1',
            title: 'Storage pending video',
            category: 'cinema',
            category_label: 'Storage Library',
            provider: 'OPECLAX Cloud Storage',
            status: 'pending',
            thumbnail_url: null,
            stream_url: 'https://media.example.test/pending.mp4',
            stream_type: 'MP4',
          },
          {
            id: 'vod:approved-1',
            title: 'Approved VOD',
            category: 'documentary',
            category_label: 'Tài liệu',
            provider: 'Verified provider',
            status: 'approved',
            thumbnail_url: null,
            stream_url: 'https://media.example.test/approved.mp4',
            stream_type: 'MP4',
          },
        ],
      }),
    });
  });

  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  const feed = page.getByTestId('video-feed');
  await expect(feed).toContainText('Storage pending video');
  await expect(feed).toContainText('Approved VOD');

  await expect(page.getByRole('button', {name: 'Nguồn phát chưa xác minh: Storage pending video'})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Phát Approved VOD'})).toBeEnabled();

  await page.getByRole('button', {name: 'Mở menu'}).click();
  const nav = page.getByRole('navigation', {name: 'Điều hướng chính'});
  await expect(nav.getByRole('button', {name: 'Tất cả video'})).toBeVisible();
  await expect(nav.getByText(/Live|livestream|phát trực tiếp/i)).toHaveCount(0);

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});
