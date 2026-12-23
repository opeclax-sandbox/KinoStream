import {expect, test} from '@playwright/test';

const catalog = Array.from({length: 36}, (_, index) => ({
  id: `e2e-video-${index + 1}`,
  title: `Video kiểm thử dọc số ${String(index + 1).padStart(2, '0')}`,
  description: 'Nội dung mô phỏng cho kiểm thử feed trên mobile.',
  category: index % 2 ? 'documentary' : 'cinema',
  provider: 'e2e',
  thumbnail_url: null,
  status: 'approved',
  stream_type: 'HLS',
}));

async function openFeed(page: import('@playwright/test').Page, items = catalog) {
  await page.route('**/api/video-catalog', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({items}),
  }));
  await page.route('**/api/public/creators', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/public/live-rooms', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/public/telegram/media', route => route.fulfill({json: {items: []}}));
  await page.route('**/api/public/telegram/live', route => route.fulfill({json: {items: []}}));
  await page.goto('/');
  const ageGate = page.getByRole('dialog', {name: 'Chỉ dành cho người trưởng thành'});
  await ageGate.getByRole('checkbox').check();
  await ageGate.getByRole('button', {name: 'XÁC NHẬN VÀ TIẾP TỤC'}).click();
  await expect(ageGate).toBeHidden();
  await expect(page.getByRole('heading', {name: 'Tuyển chọn'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Phát Video kiểm thử dọc số 01'})).toBeVisible();
}

test('vertical touch swipes scroll the mobile video feed forward', async ({page, context}) => {
  await openFeed(page);
  const feed = page.getByTestId('video-feed');
  await expect(feed.locator('article')).toHaveCount(36);

  const before = await page.evaluate(() => window.scrollY);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{x: 195, y: 735, id: 1}],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{x: 195, y: 260, id: 1}],
  });
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await expect.poll(() => page.evaluate(() => window.scrollY), {timeout: 3000}).toBeGreaterThan(before + 80);
  await cdp.detach();
});

test('feed can be scrolled to the end without dropping cards or horizontal overflow', async ({page}) => {
  await openFeed(page);
  const feed = page.getByTestId('video-feed');
  const cards = feed.locator('article');
  await expect(cards).toHaveCount(36);

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
  }));
  expect(dimensions.page).toBeLessThanOrEqual(dimensions.viewport + 1);

  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards.last()).toBeVisible();
  await expect(cards.first()).toHaveCount(1);
  const lastTop = await cards.last().evaluate(element => element.getBoundingClientRect().top);
  expect(lastTop).toBeLessThan(844);
});

test('repeated feed scrolling keeps card actions reachable', async ({page}) => {
  await openFeed(page);
  const cards = page.getByTestId('video-feed').locator('article');
  for (const index of [5, 11, 17, 23, 29, 35]) {
    await cards.nth(index).scrollIntoViewIfNeeded();
    await expect(cards.nth(index).getByRole('button', {name: new RegExp('Phát Video kiểm thử dọc số')})).toBeVisible();
  }
});

test('scroll settles after a smooth programmatic scroll and reports frame timing', async ({page}) => {
  await openFeed(page);
  const result = await page.evaluate(async () => {
    const frames: number[] = [];
    let previous = performance.now();
    const started = previous;
    const target = Math.min(document.documentElement.scrollHeight - innerHeight, 1200);
    window.scrollTo({top: target, behavior: 'smooth'});
    await new Promise<void>(resolve => {
      const tick = (now: number) => {
        frames.push(now - previous);
        previous = now;
        if (now - started < 1800 && Math.abs(window.scrollY - target) > 2) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    const sorted = frames.filter(value => value > 0).sort((a, b) => a - b);
    return {
      finalY: window.scrollY,
      target,
      samples: sorted.length,
      p95FrameMs: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0,
    };
  });
  expect(result.target).toBeGreaterThan(0);
  expect(Math.abs(result.finalY - result.target)).toBeLessThanOrEqual(2);
  expect(result.samples).toBeGreaterThan(0);
  // Diagnostic threshold only; hardware-specific smoothness must be measured on devices.
  expect(result.p95FrameMs).toBeLessThan(100);
});

test('hero rotation preserves focus and can be paused until explicitly resumed', async ({page}) => {
  await page.clock.install();
  await openFeed(page);
  const hero = page.getByRole('region', {name: 'Video nổi bật'});
  const title = hero.getByRole('heading');
  const firstTitle = await title.textContent();
  const play = hero.getByRole('button', {name: 'Phát ngay'});
  await play.focus();
  await page.clock.fastForward(6000);
  await expect(play).toBeFocused();
  await expect(title).toHaveText(firstTitle!);

  await hero.getByRole('button', {name: 'Tạm dừng tự động chuyển slide'}).press('Enter');
  await hero.getByRole('button', {name: 'Tiếp tục tự động chuyển slide'}).blur();
  await page.clock.fastForward(6000);
  await expect(title).toHaveText(firstTitle!);

  const resume = hero.getByRole('button', {name: 'Tiếp tục tự động chuyển slide'});
  await resume.press('Enter');
  await hero.getByRole('button', {name: 'Tạm dừng tự động chuyển slide'}).blur();
  await page.clock.fastForward(6000);
  await expect(title).not.toHaveText(firstTitle!);
});

test('choosing a pending video cancels the previous playback request', async ({page}) => {
  const playbackUrl = '**/api/video-sources/e2e-video-1/playback';
  await page.route(playbackUrl, () => {
    // Keep the approved request in flight until the next selection cancels it.
  });
  await openFeed(page, [catalog[0], {...catalog[1], status: 'pending'}]);

  const requested = page.waitForRequest(playbackUrl);
  await page.getByRole('button', {name: 'Phát Video kiểm thử dọc số 01'}).click();
  const playback = await requested;
  const cancelled = page.waitForEvent('requestfailed', {predicate: request => request === playback});

  const hero = page.getByRole('region', {name: 'Video nổi bật'});
  await hero.getByRole('tab', {name: 'Xem tiêu điểm: Video kiểm thử dọc số 02'}).click();
  await expect(hero.getByText('Chờ Admin duyệt')).toBeVisible();
  await hero.getByRole('button', {name: 'Phát ngay'}).click();
  await cancelled;
  await expect(page.getByRole('alert')).toHaveText('Video đang trong quá trình chờ Admin duyệt.');
});
