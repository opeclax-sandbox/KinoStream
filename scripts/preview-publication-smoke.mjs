import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const baseUrl = process.env.KINOSTREAM_PREVIEW_URL;
assert.ok(baseUrl, 'KINOSTREAM_PREVIEW_URL is required');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage({viewport: {width: 390, height: 844}, deviceScaleFactor: 1});
const pageErrors = [];
const htmlApiResponses = [];
const consoleErrors = [];
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('pageerror', error => pageErrors.push({message: error.message, stack: error.stack}));
page.on('response', async response => {
  const contentType = response.headers()['content-type'] || '';
  const resourceType = response.request().resourceType();
  if (['fetch', 'xhr', 'script'].includes(resourceType)) {
    const body = await response.text().catch(() => '');
    if (body.trimStart().startsWith('<')) {
      htmlApiResponses.push({url: response.url(), status: response.status(), contentType, resourceType, bodyPreview: body.slice(0, 100)});
    }
  }
});
try {
  await page.addInitScript(() => localStorage.setItem('vitamin_age_gate_v1', 'accepted'));
  const root = await page.goto(baseUrl, {waitUntil: 'domcontentloaded'});
  assert.equal(root?.status(), 200, 'Preview storefront should return HTTP 200');
  await page.waitForTimeout(2500);

  const bodyText = await page.locator('body').innerText();
  const navCount = await page.locator('nav').count();
  console.log(JSON.stringify({url: page.url(), title: await page.title(), navCount, bodyPreview: bodyText.slice(0, 1200), pageErrors, htmlApiResponses, consoleErrors}));
  assert.ok(navCount > 0, 'Storefront should render its public navigation');
  const navigation = await page.locator('nav').first().innerText();
  assert.doesNotMatch(navigation, /Trực tiếp|Live/i, 'Public navigation must not expose the Live section');
  assert.doesNotMatch(bodyText, /Live Premium|Telegram Live|Creator đang phát|Luồng video trực tiếp|Trực tiếp/i, 'Public storefront must not render Live labels or placeholders');

  const catalogResponse = await page.request.get(new URL('/api/video-catalog', baseUrl).toString());
  assert.equal(catalogResponse.status(), 200, 'Public catalog API should return HTTP 200');
  const catalog = await catalogResponse.json();
  assert.ok(Array.isArray(catalog.items), 'Public catalog must contain an items array');
  assert.ok(catalog.items.length > 0, 'Preview catalog should contain at least one approved item');
  const isApproved = item => String(item.moderation_status ?? item.moderationStatus ?? item.status ?? '').trim().toLowerCase() === 'approved';
  assert.ok(catalog.items.every(isApproved), 'Public catalog must contain approved items only');
  const missingCoverIds = catalog.items.filter(item => !(typeof item.thumbnail_url === 'string' && item.thumbnail_url.trim())).map(item => item.id);
  console.log(JSON.stringify({missingCoverIds, catalogFieldAudit: catalog.items.map(item => ({
    id: item.id,
    fields: Object.keys(item).sort(),
    coverFields: Object.fromEntries(['thumbnail_url', 'thumbnail', 'poster_url', 'poster', 'cover_url', 'cover', 'image_url', 'image', 'logo_url', 'artwork_url'].map(key => [key, Boolean(item[key])])),
    metadataFields: item.metadata && typeof item.metadata === 'object' ? Object.keys(item.metadata).sort() : [],
  }))}));

  const videoButton = page.locator('nav button').filter({hasText: /^Video$/}).first();
  assert.equal(await videoButton.count(), 1, 'Public navigation should contain one Video button');
  await videoButton.click({force: true});
  await page.waitForTimeout(1000);
  const displayTitle = item => item.title?.trim() === 'Luồng video trực tiếp'
    ? `Video ${item.category === 'cinema' ? 'điện ảnh' : item.category === 'documentary' ? 'tài liệu' : item.category === 'music' ? 'âm nhạc' : item.category === 'sports' ? 'thể thao' : item.category === 'culture' ? 'văn hóa' : 'theo yêu cầu'}`
    : item.title;
  for (const item of catalog.items) {
    assert.equal(await page.getByText(displayTitle(item), {exact: true}).count() > 0, true, `Approved item should appear in the public Video view: ${item.id}`);
  }

  const blockedPlayback = await page.request.get(new URL('/api/video-sources/__unapproved_preview_probe__/playback', baseUrl).toString());
  assert.equal(blockedPlayback.status(), 404, 'Unknown/unapproved playback IDs must be denied');
  const approvedIds = catalog.items.map(item => item.id);
  if (approvedIds.length) {
    const playback = await page.request.get(new URL('/api/video-sources/' + encodeURIComponent(approvedIds[0]) + '/playback', baseUrl).toString());
    assert.equal(playback.status(), 200, 'Approved source playback must remain available');
  }

  console.log(JSON.stringify({pageErrors, htmlApiResponses, consoleErrors}));
  if (missingCoverIds.length) assert.match(bodyText, /Ảnh bìa chưa khả dụng/, 'Approved videos without source cover images should render a clear fallback');
  assert.deepEqual(pageErrors, [], 'Storefront must not emit uncaught browser errors');
  assert.deepEqual(htmlApiResponses, [], 'API fetches must not fall through to the SPA HTML response');
  await mkdir('artifacts', {recursive: true});
  await page.screenshot({path: 'artifacts/preview-moderation-mobile.png', fullPage: true});
  console.log(JSON.stringify({ok: true, approvedItems: catalog.items.length, liveNavigationHidden: true, pendingPlaybackBlocked: blockedPlayback.status(), screenshot: 'artifacts/preview-moderation-mobile.png'}));
} finally {
  await browser.close();
}
