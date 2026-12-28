import type { Page, Route } from '@playwright/test';
import { boxOf, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const DRAWER = '#section-drawer';
const BUTTONS_TO_LINKS_PX = 32;
const BETWEEN_LINKS_PX = 24;
const SUBPIXEL_PX = 0.5;
const SHORT_SCREEN_PX = 667;
const PHONES = [{ width: WIDTH.PHONE_NARROW, height: SHORT_SCREEN_PX }, VIEWPORTS.PHONE];

for (const viewport of PHONES) {
  for (const path of ['/', '/pt']) {
    test(`the phone menu keeps its spacing at ${viewport.width} wide on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize(viewport);
      await gotoSettled(page, path);
      await openSectionMenu(page);
      await grown(page);

      const buttons = await boxOf(page.locator(`${DRAWER} .wm-links a`).first(), 'the buttons');
      const links = await Promise.all(
        (await page.locator(`${DRAWER} .wm-links a:nth-child(n + 3)`).all()).map((link) =>
          boxOf(link, 'a link'),
        ),
      );
      for (const [index, link] of links.entries()) {
        expect(link.y - (buttons.y + buttons.height)).toBeGreaterThanOrEqual(
          BUTTONS_TO_LINKS_PX - SUBPIXEL_PX,
        );
        for (const other of links.slice(index + 1)) {
          const across = Math.max(
            other.x - (link.x + link.width),
            link.x - (other.x + other.width),
          );
          const down = Math.max(
            other.y - (link.y + link.height),
            link.y - (other.y + other.height),
          );
          expect(Math.max(across, down)).toBeGreaterThanOrEqual(BETWEEN_LINKS_PX - SUBPIXEL_PX);
        }
      }
      expect(
        await page.locator(DRAWER).evaluate((menu) => menu.scrollWidth - menu.clientWidth),
      ).toBe(0);
    });
  }
}

const PICTURES = /\/menu-(shots|view)\//;
const WINDOW_PICTURE = /\/menu-shots\/[\w-]+\/\w+\/\w+\/window\//;
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>';

const grown = (page: Page) =>
  page.waitForFunction(() => {
    const view = document.getElementsByClassName('wm-view')[0];
    return !!view && view.getAnimations().length === 0;
  });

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
    await grown(page);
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
