import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';

function setup(t: TestContext, consent: string | null) {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {localStorage: {getItem: (key: string) => key === 'vitamin_age_gate_v1' ? consent : null, setItem() {}}},
  });
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const Analytics = t.mock.fn(() => null);
  const SpeedInsights = t.mock.fn(() => null);
  t.mock.module('@vercel/analytics/react', {namedExports: {Analytics}});
  t.mock.module('@vercel/speed-insights/react', {namedExports: {SpeedInsights}});
}

test('storefront renders a VOD-only mobile shell without sample media or Live UI', async (t) => {
  setup(t, 'accepted');
  const {default: App} = await import('./App');
  const html = renderToStaticMarkup(<App />);
  assert.ok(html.includes('KinoStream'));
  assert.doesNotMatch(html, /Trang chủ video/);
  assert.match(html, /DISCOVER · CHỦ ĐỀ/);
  assert.doesNotMatch(html, /TẤT CẢ/);
  assert.doesNotMatch(html, /Chỉ video đã duyệt, đủ bằng chứng quyền phân phối và xác minh an toàn mới xuất hiện/);
  assert.match(html, /Video/);
  assert.match(html, /video-feed/);
  assert.ok(!html.includes('Quản trị') && !html.includes('admin.html'));
  assert.doesNotMatch(html, /Trực tiếp|Live|livestream|M3U|Creator đang phát|Telegram Live/);
  assert.doesNotMatch(html, /Đêm Mưa Phố Đèn Lồng|Hải Trình Vịnh Băng Bắc Âu|Phiên Thu Âm Băng Từ Mộc/);
});

test('storefront blocks content until age-gate consent is accepted', async (t) => {
  setup(t, null);
  const {default: App} = await import('./App');
  const html = renderToStaticMarkup(<App />);
  assert.match(html, /aria-labelledby="kinostream-age-title"/);
  assert.match(html, /Chỉ dành cho người trưởng thành/);
  assert.match(html, /XÁC NHẬN VÀ TIẾP TỤC/);
});

test('real media cards remain visible without inventing cover art', async () => {
  const {MediaCard} = await import('./components/MediaCard');
  const {MEDIA_CATALOG} = await import('./utils/mediaCatalog');
  const item = {...MEDIA_CATALOG[0], thumbnail: null};
  const html = renderToStaticMarkup(<MediaCard item={item} isSaved={false} onPlay={() => {}} onToggleSave={() => {}} />);
  assert.match(html, /Ảnh bìa nguồn chưa khả dụng/);
  assert.match(html, /Đêm Mưa Phố Đèn Lồng/);
  assert.match(html, /aria-label="Phát/);
});
