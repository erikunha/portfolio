import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { revealDeferredContent } from '@/tests/e2e/_helpers/snapshot';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const FORM_SELECTOR = '[data-testid="contact-form"]';
const WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE_COMPACT, WIDTH.PHONE] as const;
const ROUTES = ['/', '/pt'] as const;
const SUBPIXEL_PX = 1;

for (const route of ROUTES) {
  for (const width of WIDTHS) {
    test(`${route} at ${width}px: the error summary lines sit at the text rhythm`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await freezeMotion(page);
      await gotoSettled(page, route);
      await revealDeferredContent(page);
      await scrollToCenter(page.locator(FORM_SELECTOR));
      await waitForHydration(page, FORM_SELECTOR);
      await page.locator(`${FORM_SELECTOR} button[type="submit"]`).click();
      await expect(page.locator('.contact-alert')).toBeVisible();
      const measured = await page.evaluate(() => {
        const paragraph = document.querySelector('.contact-alert p') as HTMLElement;
        const style = getComputedStyle(paragraph);
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        const tops = new Set(
          [...range.getClientRects()]
            .filter((rect) => rect.width > 0)
            .map((r) => Math.round(r.top)),
        );
        const fieldHint = document.querySelector('.contact-form .field-error') as HTMLElement;
        return {
          height: paragraph.getBoundingClientRect().height,
          lines: tops.size,
          lineHeight: Number.parseFloat(style.lineHeight),
          hintLineHeight: Number.parseFloat(getComputedStyle(fieldHint).lineHeight),
        };
      });
      expect(measured.lines, 'the summary wraps at this width').toBeGreaterThan(1);
      expect(
        Math.abs(measured.height - measured.lines * measured.lineHeight),
        'a link in the summary must not make its line taller than the text line',
      ).toBeLessThanOrEqual(SUBPIXEL_PX * measured.lines);
    });
  }
}
