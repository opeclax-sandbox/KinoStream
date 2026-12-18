import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';

function mockAnalytics(t: TestContext) {
  // Observe renders without running the SDK or sending telemetry.
  const Analytics = t.mock.fn(() => null);
  t.mock.module('@vercel/analytics/react', {namedExports: {Analytics}});
  return Analytics.mock;
}

test('the storefront renders exactly one Analytics instance on initial load', async (t) => {
  const analytics = mockAnalytics(t);

  const {default: App} = await import('./App');
  const html = renderToStaticMarkup(<App />);

  assert.match(html, /<span>KinoStream<\/span>/);
  assert.equal(analytics.callCount(), 1);
});

test('the admin page does not render Analytics', async (t) => {
  const analytics = mockAnalytics(t);

  const {default: AdminApp} = await import('./AdminApp');
  const html = renderToStaticMarkup(<AdminApp />);

  assert.match(html, /KinoStream Admin/);
  assert.equal(analytics.callCount(), 0);
});
