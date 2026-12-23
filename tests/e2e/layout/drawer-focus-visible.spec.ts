import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { waitForSameReading } from '@/tests/e2e/_helpers/observe-window';
import { expect, test } from '@/tests/e2e/_helpers/test';

const DRAWER = '.section-menu';
const HEAD = '.menu-head';
const DRAWER_VIEWPORTS = [
  { width: WIDTH.PHONE, height: 640 },
  { width: WIDTH.DESKTOP, height: 520 },
];
const FOCUS_STILL_GAP_MS = 100;

for (const viewport of DRAWER_VIEWPORTS) {
  test(`backward Tab through the long drawer never lands under the sticky head at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/design-system');
    await openSectionMenu(page);
    const drawer = page.locator(DRAWER);
    await expect(drawer).toHaveClass(/is-open/);
    const overflows = await drawer.evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(overflows, 'the design-system drawer must be taller than the viewport').toBe(true);
    const focusPlace = () =>
      drawer.evaluate((el) => {
        const active = document.activeElement;
        return {
          inDrawer: el.contains(active),
          top: active?.getBoundingClientRect().top,
          scrolled: el.scrollTop,
          drawerTop: el.getBoundingClientRect().top,
        };
      });
    await expect.poll(async () => (await focusPlace()).inDrawer).toBe(true);
    await waitForSameReading(focusPlace, FOCUS_STILL_GAP_MS);

    const controls = await drawer.locator('a[href], button').count();
    for (let step = 0; step < controls + 1; step++) {
      await page.keyboard.press('Shift+Tab');
      await waitForSameReading(focusPlace, FOCUS_STILL_GAP_MS);
      const { focusedTop, headBottom, inDrawer, inHead } = await page.evaluate(
        ([drawerSelector, headSelector]) => {
          const active = document.activeElement as HTMLElement | null;
          const head = document.querySelector(headSelector as string);
          const drawerEl = document.querySelector(drawerSelector as string);
          return {
            focusedTop: active?.getBoundingClientRect().top ?? 0,
            headBottom: head?.getBoundingClientRect().bottom ?? 0,
            inDrawer: Boolean(active && drawerEl?.contains(active)),
            inHead: Boolean(active && head?.contains(active)),
          };
        },
        [DRAWER, HEAD],
      );
      expect(inDrawer, 'focus stays inside the open drawer').toBe(true);
      if (inHead) continue;
      expect(
        focusedTop,
        `WCAG 2.4.11: step ${step} focused an item at ${focusedTop}px under a head that ends at ${headBottom}px`,
      ).toBeGreaterThanOrEqual(headBottom - 1);
    }
  });
}
