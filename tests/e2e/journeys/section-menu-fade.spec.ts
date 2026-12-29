import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { menuSettled, stubMenuPictures } from '@/tests/e2e/_helpers/menu-pictures';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const OPENED = [
  'section-menu background-color 0 100',
  'wm-line opacity 140 200',
  'wm-links opacity 140 200',
  'wm-names opacity 50 210',
  'wm-names transform 50 210',
  'wm-strip opacity 140 200',
  'wm-top opacity 40 160',
  'wm-view opacity 100 220',
  'wm-view transform 100 220',
];
const CLOSED = ['section-menu opacity 0 140'];

async function recordMenuFades(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { menuFades: seen });
    document.addEventListener('transitionrun', ({ target, propertyName }) => {
      const part = target as Element;
      if (!part.matches('.section-menu, .wm > *, .wm-slot > *')) return;
      const style = getComputedStyle(part);
      const index = style.transitionProperty.split(', ').indexOf(propertyName);
      const [delay, duration] = [style.transitionDelay, style.transitionDuration].map((times) =>
        Math.round(Number.parseFloat(times.split(', ')[index] ?? '') * 1000),
      );
      seen.push(`${part.classList[0]} ${propertyName} ${delay} ${duration}`);
    });
  });
}

const takeFades = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { menuFades: string[] }).menuFades.splice(0).toSorted(),
  );

for (const [size, viewport] of [
  ['phone', VIEWPORTS.PHONE],
  ['desktop', VIEWPORTS.DESKTOP],
] as const) {
  test.describe(`the menu on the ${size}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(viewport);
      await stubMenuPictures(page);
      await gotoSettled(page, '/');
      await recordMenuFades(page);
    });

    test('fades in from the side of its button and fades out faster', {
      tag: '@cross-browser',
    }, async ({ page }) => {
      const menu = page.locator('#section-drawer');
      await openSectionMenu(page);
      await menuSettled(page);
      expect(await takeFades(page)).toEqual(OPENED);
      await expect(menu.locator('.wm-view')).toHaveCSS('transform', 'none');

      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      expect(await takeFades(page)).toEqual(CLOSED);
    });

    test('stops the fade in progress when MOTION is turned off', {
      tag: '@cross-browser',
    }, async ({ page }) => {
      const menu = page.locator('#section-drawer');
      const running = () => menu.evaluate((panel) => panel.getAnimations({ subtree: true }).length);
      await page.evaluate(() => {
        document.addEventListener('transitionrun', ({ target }) => {
          for (const each of (target as Element).getAnimations()) each.pause();
        });
      });
      await openSectionMenu(page);
      await expect.poll(running).toBeGreaterThan(0);

      await menu.locator('[data-motion-toggle]').click();

      await expect.poll(running).toBe(0);
    });

    test('opens and closes at once with MOTION off', {
      tag: '@cross-browser',
    }, async ({ page }) => {
      const menu = page.locator('#section-drawer');
      await openSectionMenu(page);
      await menuSettled(page);
      await menu.locator('[data-motion-toggle]').click();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await takeFades(page);

      await openSectionMenu(page);
      await expect(menu.locator('.wm-view')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      expect(await takeFades(page)).toEqual([]);
    });
  });
}
