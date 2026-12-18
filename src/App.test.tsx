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
  const localStorage = {getItem};
  for (const [key, value] of Object.entries({window: {localStorage}, localStorage})) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {configurable: true, value});
    t.after(() => {
      if (original) {
        Object.defineProperty(globalThis, key, original);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    });
  }
}

test('the storefront renders exactly one Analytics instance on initial load', async (t) => {
  const analytics = mockAnalytics(t);

  const {default: App} = await import('./App');
  const html = renderToStaticMarkup(<App />);

  assert.match(html, /<span>KinoStream<\/span>/);
  assert.equal(analytics.callCount(), 1);
});

test('the admin page renders Analytics while checking the admin session', async (t) => {
  const analytics = mockAnalytics(t);
  const {default: AdminApp} = await import('./AdminApp');

  await t.test('renders exactly one Analytics instance without browser storage', () => {
    const html = renderToStaticMarkup(<AdminApp />);

    assert.match(html, /KinoStream Admin/);
    assert.match(html, /Đang kiểm tra phiên/);
    assert.equal(analytics.callCount(), 1);
  });

  await t.test('renders exactly one Analytics instance and ignores stored moderation sources', (t) => {
    analytics.resetCalls();
    const storedSource = {...DEFAULT_ADMIN_SOURCES[0], id: 'stored-source', title: 'Stored test source'};
    mockBrowserStorage(t, (key) => key === ADMIN_SOURCES_STORAGE_KEY ? JSON.stringify([storedSource]) : null);

    const html = renderToStaticMarkup(<AdminApp />);

    assert.match(html, /Đang kiểm tra phiên/);
    assert.doesNotMatch(html, /Stored test source|Hàng đợi kiểm duyệt/);
    assert.equal(analytics.callCount(), 1);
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

      assert.match(html, /Đang kiểm tra phiên/);
      assert.doesNotMatch(html, /Hàng đợi kiểm duyệt/);
      assert.ok(!html.includes(DEFAULT_ADMIN_SOURCES[0].title), 'does not render a default source');
      assert.equal(analytics.callCount(), 1);
    });
  }
});
