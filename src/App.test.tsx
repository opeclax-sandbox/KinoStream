import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {ADMIN_SOURCES_STORAGE_KEY, DEFAULT_ADMIN_SOURCES} from './utils/adminSources';

function mockAnalytics(t: TestContext) {
  // Observe renders without running the SDK or sending telemetry.
  const Analytics = t.mock.fn(() => null);
  t.mock.module('@vercel/analytics/react', {namedExports: {Analytics}});
  return Analytics.mock;
}

function mockBrowserStorage(t: TestContext, getItem: Storage['getItem']) {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {localStorage: {getItem}},
  });
  t.after(() => {
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  });
}

test('the storefront renders exactly one Analytics instance on initial load', async (t) => {
  const analytics = mockAnalytics(t);

  const {default: App} = await import('./App');
  const html = renderToStaticMarkup(<App />);

  assert.match(html, /<span>VITAMIN\.LIVE<\/span>/);
  assert.doesNotMatch(html, /Đêm Mưa Phố Đèn Lồng|Hải Trình Vịnh Băng Bắc Âu|Phiên Thu Âm Băng Từ Mộc/);
  assert.doesNotMatch(html, /aria-label="Tiêu điểm nổi bật"/);
  assert.doesNotMatch(html, /auth\.html|Đăng nhập \/ Đăng ký/);
  assert.match(html, /aria-label="Mở menu điều hướng"/);
  assert.match(html, /aria-controls="primary-navigation-menu"/);
  assert.doesNotMatch(html, /Thanh điều hướng di động|fixed bottom-0/);
  assert.match(html, /Video mới cập nhật/);
  assert.doesNotMatch(html, /Trực tiếp|Creator Live Studio|Telegram Live|Truyền hình M3U|aria-label=\"Danh sách kênh truyền hình/);
  assert.equal(analytics.callCount(), 1);
});

test('the admin page renders Analytics before the API queue loads', async (t) => {
  const analytics = mockAnalytics(t);
  const {default: AdminApp} = await import('./AdminApp');

  await t.test('renders exactly one Analytics instance without browser storage', () => {
    const html = renderToStaticMarkup(<AdminApp />);

    assert.match(html, /VITAMIN\.LIVE Admin/);
    assert.match(html, /Phê duyệt video/);
    assert.doesNotMatch(html, /Tải video MP4 lên Cloudflare Stream|Nhập URL phát video trực tiếp|Nạp tệp nguồn \(JSON \/ M3U\)/);
    assert.doesNotMatch(html, /Xóa nguồn|Nhập URL trực tiếp ở trên/);
    assert.equal(analytics.callCount(), 1);
  });

  await t.test('renders exactly one Analytics instance without displaying legacy stored sources', (t) => {
    analytics.resetCalls();
    const storedSource = {...DEFAULT_ADMIN_SOURCES[0], id: 'stored-source', title: 'Stored test source'};
    mockBrowserStorage(t, (key) => key === ADMIN_SOURCES_STORAGE_KEY ? JSON.stringify([storedSource]) : null);

    const html = renderToStaticMarkup(<AdminApp />);

    assert.doesNotMatch(html, /Stored test source/);
    assert.match(html, /Không có nguồn nào trong trạng thái này/);
    assert.equal(analytics.callCount(), 1);
  });

  await t.test('does not restore a legacy API token into the connection form', (t) => {
    const requestedKeys: string[] = [];
    mockBrowserStorage(t, (key) => {
      requestedKeys.push(key);
      return key === 'kinostream_hgxxx_admin_token_v1' ? 'legacy-test-token' : null;
    });

    const html = renderToStaticMarkup(<AdminApp />);
    assert.ok(!requestedKeys.includes('kinostream_hgxxx_admin_token_v1'));
    assert.doesNotMatch(html, /legacy-test-token/);
    assert.match(html, /<input\b(?=[^>]*id="hgxxx-admin-password")(?=[^>]*type="password")(?=[^>]*value="")[^>]*>/);
    assert.match(html, /<button\b[^>]*disabled=""[^>]*>Đang xác nhận…<\/button>/);
  });

  for (const {state, raw} of [
    {state: 'no saved sources', raw: null},
    {state: 'an empty saved source list', raw: '[]'},
    {state: 'malformed saved source data', raw: '[invalid JSON'},
  ]) {
    await t.test(`renders exactly one Analytics instance with ${state}`, (t) => {
      analytics.resetCalls();
      mockBrowserStorage(t, (key) => key === ADMIN_SOURCES_STORAGE_KEY ? raw : null);

      const html = renderToStaticMarkup(<AdminApp />);

      assert.match(html, /Không có nguồn nào trong trạng thái này/);
      assert.ok(!html.includes(DEFAULT_ADMIN_SOURCES[0].title), 'does not render a default source');
      assert.equal(analytics.callCount(), 1);
    });
  }
});

test('the age gate blocks the storefront unless acceptance was previously saved', async (t) => {
  mockAnalytics(t);
  const {default: App} = await import('./App');

  for (const {label, value} of [
    {label: 'missing consent', value: null},
    {label: 'unrecognized consent', value: 'yes'},
    {label: 'saved acceptance', value: 'accepted'},
  ]) {
    await t.test(label, (t) => {
      mockBrowserStorage(t, (key) => key === 'vitamin_age_gate_v1' ? value : null);
      const html = renderToStaticMarkup(<App />);
      if (value === 'accepted') {
        assert.doesNotMatch(html, /aria-labelledby="vitamin-age-title"| inert=""/);
      } else {
        assert.match(html, /role="dialog" aria-modal="true" aria-labelledby="vitamin-age-title"/);
        assert.match(html, /<div inert="" class="contents">/);
        assert.match(html, /<input\b[^>]*type="checkbox"/);
        assert.match(html, /<button[^>]* disabled=""[^>]*>XÁC NHẬN VÀ TIẾP TỤC<\/button>/);
      }
    });
  }

  await t.test('unavailable browser storage leaves the gate active', (t) => {
    mockBrowserStorage(t, () => { throw new Error('storage unavailable'); });
    const html = renderToStaticMarkup(<App />);
    assert.match(html, /aria-labelledby="vitamin-age-title"/);
    assert.match(html, /<div inert="" class="contents">/);
  });
});

test('the player is an inline region on the storefront and a dialog in Admin', async () => {
  const {VideoPlayerModal} = await import('./components/VideoPlayerModal');
  const {MEDIA_CATALOG} = await import('./utils/mediaCatalog');
  const props = {
    item: {...MEDIA_CATALOG[0], streamUrl: 'https://example.test/video.mp4'},
    upNext: [],
    isSaved: false,
    onClose() {},
    onSelectVideo() {},
    onToggleSave() {},
    onOpenShare() {},
  };

  const embedded = renderToStaticMarkup(<VideoPlayerModal {...props} embedded />);
  assert.match(embedded, /role="region" aria-labelledby="player-modal-title"/);
  assert.doesNotMatch(embedded, /aria-modal=/);
  assert.match(embedded, /id="video-seek"/);

  const modal = renderToStaticMarkup(<VideoPlayerModal {...props} />);
  assert.match(modal, /role="dialog" aria-modal="true"/);

});


test('real video cards and featured slots remain visible when thumbnails are missing', async () => {
test('all media cards stay visible while hero banners require a real source thumbnail', async () => {
  const {MediaCard} = await import('./components/MediaCard');
  const {HeroCarousel} = await import('./components/HeroCarousel');
  const {MEDIA_CATALOG} = await import('./utils/mediaCatalog');
  const missingThumbnail = {...MEDIA_CATALOG[0], thumbnail: null};
  const card = renderToStaticMarkup(<MediaCard item={missingThumbnail} isSaved={false} onPlay={() => {}} onToggleSave={() => {}} />);
  const hero = renderToStaticMarkup(<HeroCarousel items={[missingThumbnail]} savedIds={[]} onPlay={() => {}} onToggleSave={() => {}} />);
  assert.match(card, /Đang cập nhật ảnh/);
  assert.match(card, /aria-label="Phát/);
  assert.match(hero, /Tiêu điểm nổi bật/);
  assert.match(hero, /Đêm Mưa Phố Đèn Lồng/);
});

test('featured area keeps a visible empty video slot when no approved records exist', async () => {
  const {HeroCarousel} = await import('./components/HeroCarousel');
  const hero = renderToStaticMarkup(<HeroCarousel items={[]} savedIds={[]} onPlay={() => {}} onToggleSave={() => {}} />);
  assert.match(hero, /Video nổi bật/);
  assert.match(hero, /Video đã được duyệt sẽ hiển thị/);
  assert.match(card, /Ảnh bìa nguồn chưa khả dụng/);
  assert.match(card, /Đêm Mưa Phố Đèn Lồng/);
  assert.equal(hero, '');
});
