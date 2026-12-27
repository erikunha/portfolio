import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { CRASH_SURFACE, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { BADGE_ROUTE, PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const ROUTES = [...Object.values(PUBLIC_ROUTES).flat(), '/design-system', BADGE_ROUTE];
const FULL_HD = { width: WIDTH.DESKTOP_FULL_HD, height: 1080 } as const;
const DIGEST = '1a2b3c4d5e6f9f0e';

function sideOfTheRain(page: Page) {
  return page.evaluate(() => {
    const EDGE = 4;
    const OPAQUE = /^rgb\(|^#|, 1\)$/;
    const rain = document.querySelector('body > canvas') as HTMLCanvasElement;
    const box = rain.getBoundingClientRect();
    const seen = (x: number) => {
      const y = innerHeight / 2;
      const inside = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      const covers = document
        .elementsFromPoint(x, y)
        .filter((element) => element !== document.body && element !== document.documentElement)
        .filter((element) => OPAQUE.test(getComputedStyle(element).backgroundColor));
      const { opacity, visibility } = getComputedStyle(rain);
      return inside && covers.length === 0 && Number(opacity) > 0 && visibility === 'visible';
    };
    const page = document.documentElement.getBoundingClientRect();
    return { left: seen(page.left + EDGE), right: seen(page.right - EDGE) };
  });
}

for (const [name, viewport] of [
  ['a full HD screen', FULL_HD],
  ['a phone', VIEWPORTS.PHONE],
] as const) {
  test.describe(`the rain of the site on ${name}`, { tag: '@cross-browser' }, () => {
    test.use({ viewport });

    for (const route of ROUTES) {
      test(`shows at both sides of ${route}`, async ({ page }) => {
        await gotoSettled(page, route);
        await expect(page.locator('body > canvas')).toHaveCount(1);
        await expect.poll(() => sideOfTheRain(page)).toEqual({ left: true, right: true });
      });
    }

    test('shows at both sides of the 500 screen', async ({ page }) => {
      await crashOnce(page, CRASH_SURFACE.route, DIGEST);
      await page.goto('/');
      await expect(page.locator('.water-number[data-code="500"]')).toBeVisible();
      await expect(page.locator('body > canvas')).toHaveCount(1);
      await expect.poll(() => sideOfTheRain(page)).toEqual({ left: true, right: true });
    });
  });
}
