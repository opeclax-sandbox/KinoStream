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
  const navigation = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
  for (const label of ['Khám phá', 'Trực tiếp', 'Phát', 'Creator', 'Ví', 'Hồ sơ']) {
    assert.ok(navigation.includes(`>${label}</span>`), `renders the ${label} navigation button`);
  }
  assert.equal(analytics.callCount(), 1);
});

test('the admin page renders Analytics before the API queue loads', async (t) => {
  const analytics = mockAnalytics(t);
  const {default: AdminApp} = await import('./AdminApp');

  await t.test('renders exactly one Analytics instance without browser storage', () => {
    const html = renderToStaticMarkup(<AdminApp />);

    assert.match(html, /HGXXX Admin/);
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
