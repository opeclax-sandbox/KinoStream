import {expect, test, type Page} from '@playwright/test';

const video = {id: 'vod-approval-test', title: 'Catalog approval example'};
const playbackUrl = `**/api/video-sources/${video.id}/playback`;

async function openCatalog(page: Page, statusFields: {status?: string | null; approvalStatus?: string}) {
  await page.addInitScript(() => localStorage.setItem('vitamin_age_gate_v1', 'accepted'));
  await page.route('**/api/video-catalog**', route => route.fulfill({
    json: {items: [{...video, ...statusFields}]},
  }));
  const playbackRequests: string[] = [];
  await page.route(playbackUrl, route => {
    playbackRequests.push(route.request().method());
    return route.fulfill({status: 403, json: {error: 'playback_unavailable'}});
  });
  await page.goto('/');
  return {
    play: page.getByTestId('video-feed').getByRole('button', {name: `Phát ${video.title}`, exact: true}),
    playbackRequests,
  };
}

test('an approved VOD card requests playback even when the payload has a conflicting approvalStatus', async ({page}) => {
  const {play, playbackRequests} = await openCatalog(page, {status: 'approved', approvalStatus: 'pending'});

  await Promise.all([page.waitForResponse(playbackUrl), play.click()]);

  expect(playbackRequests).toEqual(['GET']);
});

const unapprovedCases = [
  {name: 'pending despite a claimed approval', fields: {status: 'pending', approvalStatus: 'approved'}},
  {name: 'rejected', fields: {status: 'rejected'}},
  {name: 'missing', fields: {}},
  {name: 'null', fields: {status: null}},
  {name: 'uppercase', fields: {status: 'APPROVED'}},
];

for (const {name, fields} of unapprovedCases) {
  test(`VOD playback is blocked when the catalog status is ${name}`, async ({page}) => {
    const {play, playbackRequests} = await openCatalog(page, fields);

    await play.click();

    await expect(page.getByRole('alert')).toHaveText(/Video chưa đáp ứng điều kiện công khai và phát\./);
    expect(playbackRequests).toEqual([]);
  });
}
