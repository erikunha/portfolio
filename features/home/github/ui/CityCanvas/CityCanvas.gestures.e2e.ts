import { button, freePoint, openStill, skyline, WORDS } from '@/tests/e2e/_helpers/city-view';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { waitForSameReading } from '@/tests/e2e/_helpers/observe-window';
import { expect, test } from '@/tests/e2e/_helpers/test';

const DRAG_PX = 96;
const WHEEL_PX = 120;

test.describe('city mouse gestures', () => {
  test.slow();
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'These gestures need a mouse and keyboard');
  });

  for (const mouseButton of ['right', 'left'] as const) {
    const shifted = mouseButton === 'left';
    test(`${shifted ? 'Shift' : 'Right button'} drag slides the city with the pointer`, async ({
      page,
    }) => {
      const stage = await openStill(page, VIEWPORTS.DESKTOP);
      const home = button(page, WORDS.home);
      const opening = await skyline(page, stage);
      const { x, y } = await freePoint(page);
      if (shifted) await page.keyboard.down('Shift');
      await page.mouse.move(x, y);
      await page.mouse.down({ button: mouseButton });
      await page.mouse.move(x + DRAG_PX, y);
      await expect(home).toBeVisible();
      expect((await skyline(page, stage)).centre).toBeGreaterThan(opening.centre);
      await page.mouse.move(x, y);
      await page.mouse.up({ button: mouseButton });
      if (shifted) await page.keyboard.up('Shift');
      await expect(home).toBeHidden();
    });
  }

  test('the wheel scrolls the page and Ctrl with the wheel changes the city scale', async ({
    page,
  }) => {
    const stage = await openStill(page, VIEWPORTS.DESKTOP);
    const home = button(page, WORDS.home);
    const opening = await skyline(page, stage);
    const point = await freePoint(page);
    await page.mouse.move(point.x, point.y);
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, WHEEL_PX);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
    await expect(home).toBeHidden();

    await waitForSameReading(() => page.evaluate(() => window.scrollY), 300);
    const next = await freePoint(page);
    await page.mouse.move(next.x, next.y);
    const scrolled = await page.evaluate(() => window.scrollY);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, WHEEL_PX);
    await expect(home).toBeVisible();
    await waitForSameReading(() => page.evaluate(() => window.scrollY), 300);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    expect((await skyline(page, stage)).span).toBeLessThan(opening.span);
    await page.mouse.wheel(0, -WHEEL_PX);
    await page.keyboard.up('Control');
    await expect(home).toBeHidden();
  });
});
