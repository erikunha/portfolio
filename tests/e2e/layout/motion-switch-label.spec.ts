import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { gotoHydrated, MOTION_TOPBAR_TOGGLE } from '@/tests/e2e/_helpers/hydration';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const HOMES = ['/', '/pt'] as const;
const BROWSER_TEXT_SIZES = [
  { scale: '100%', pixels: 16 },
  { scale: '200%', pixels: 32 },
] as const;

function headerBoxes(page: Page) {
  return page
    .getByRole('banner')
    .locator('a:visible, button:visible')
    .evaluateAll((controls) =>
      controls.map((control) => {
        const { x, y, width, height } = control.getBoundingClientRect();
        return [x, y, width, height].map(Math.round).join(' ');
      }),
    );
}

for (const path of HOMES) {
  test(`${path} keeps every header control in place when the motion switch flips`, async ({
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await gotoHydrated(page, path, MOTION_TOPBAR_TOGGLE);
    const toggle = page.locator(MOTION_TOPBAR_TOGGLE);
    const pressed = await toggle.getAttribute('aria-pressed');
    const before = await headerBoxes(page);

    await toggle.click();
    await expect(toggle).not.toHaveAttribute('aria-pressed', String(pressed));

    expect(before.length).toBeGreaterThan(0);
    expect(await headerBoxes(page)).toEqual(before);
  });
}

for (const { scale, pixels } of BROWSER_TEXT_SIZES) {
  test(`/pt at 1280 with text at ${scale} keeps the header inside the window`, async ({ page }) => {
    const browser = await page.context().newCDPSession(page);
    await browser.send('Page.setFontSizes', { fontSizes: { standard: pixels } });
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await page.goto('/pt');
    const banner = page.getByRole('banner');
    await expect(banner).toBeVisible();
    const outside = await banner.evaluate((header) => {
      const limit = document.documentElement.clientWidth;
      const controls = [...header.querySelectorAll('a, button')].filter(
        (control) => control.getClientRects().length > 0,
      );
      return {
        rootPixels: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        controls: controls.length,
        overflow: header.scrollWidth - header.clientWidth,
        clipped: controls
          .filter((control) => control.getBoundingClientRect().right > limit)
          .map((control) => control.textContent),
      };
    });

    expect(outside.rootPixels).toBe(pixels);
    expect(outside.controls).toBeGreaterThan(0);
    expect(outside.overflow).toBeLessThanOrEqual(0);
    expect(outside.clipped).toEqual([]);
  });
}
