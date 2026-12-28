import type { Route } from '@playwright/test';
import { boxOf, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { menuZoomDone } from '@/tests/e2e/_helpers/menu-pictures';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const DRAWER = '#section-drawer';
const PICTURES = /\/menu-(shots|view)\//;
const WINDOW_PICTURE = /\/menu-shots\/[\w-]+\/\w+\/\w+\/window\//;
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>';

for (const viewport of [VIEWPORTS.PHONE, VIEWPORTS.DESKTOP]) {
  for (const path of ['/', '/pt']) {
    test(`nothing of the menu is fetched before it opens at ${viewport.width} on ${path}`, async ({
      page,
    }) => {
      const asked: string[] = [];
      page.on('request', (request) => {
        if (PICTURES.test(request.url())) asked.push(request.url());
      });
      const requests = trackPendingRequests(page);
      await page.setViewportSize(viewport);
      await gotoSettled(page, path);
      await requests.answered();

      expect(asked).toEqual([]);
      await expect(
        page.locator('[src*="menu-shots"], link[href*="menu-"], link[rel="preconnect"]'),
      ).toHaveCount(0);
    });
  }
}

for (const saveData of [false, true]) {
  test(`pictures arrive one at a time, saving data ${saveData ? 'on' : 'off'}`, async ({
    page,
  }) => {
    const requests = trackPendingRequests(page);
    const held: Route[] = [];
    let asked = 0;
    await page.route(WINDOW_PICTURE, (route) => {
      asked += 1;
      held.push(route);
    });
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, 'connection', { value: { saveData: value } });
    }, saveData);
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await gotoSettled(page, '/');
    await openSectionMenu(page);

    const view = page.locator(`${DRAWER} .wm-view`);
    await expect.poll(() => asked).toBe(1);
    await expect(view.locator('.wm-shot[data-on] .wm-wait')).toBeVisible();
    await menuZoomDone(page);
    const before = await boxOf(view, 'the window');
    const answer = () => held.shift()?.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
    await answer();
    await expect.poll(() => asked).toBe(saveData ? 1 : 2);
    expect(held.length).toBe(saveData ? 0 : 1);
    expect(await boxOf(view, 'the window')).toEqual(before);

    await page.keyboard.press('Escape');
    await expect(page.locator(DRAWER)).toBeHidden();
    await answer();
    await requests.answered();
    expect(asked).toBe(saveData ? 1 : 2);
  });
}
