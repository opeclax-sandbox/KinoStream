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

  const live = renderToStaticMarkup(<VideoPlayerModal {...props} embedded item={{...props.item, isLive: true}} />);
  assert.doesNotMatch(live, /id="video-seek"/);
});
