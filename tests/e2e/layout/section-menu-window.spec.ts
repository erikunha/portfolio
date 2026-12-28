import { boxOf, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { menuZoomDone } from '@/tests/e2e/_helpers/menu-pictures';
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
      await menuZoomDone(page);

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
