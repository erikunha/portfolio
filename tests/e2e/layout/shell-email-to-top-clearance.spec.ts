import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 700;
const WIDTH_STEP = 5;

const SWEEP = Math.floor((WIDTH.BELOW_TABLET - WIDTH.PHONE_NARROW) / WIDTH_STEP) + 1;

const WIDTHS = [
  ...Array.from({ length: SWEEP }, (_, index) => WIDTH.PHONE_NARROW + index * WIDTH_STEP),
  WIDTH.BELOW_TABLET,
];

test.describe('the privacy email stays out of the back-to-top column', {
  tag: '@cross-browser',
}, () => {
  test.use({ isMobile: true, hasTouch: true });

  for (const path of ['/', '/pt']) {
    test(`at every width that shows the button on ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: WIDTH.PHONE_NARROW, height: VIEWPORT_HEIGHT });
      await freezeMotion(page);
      await gotoSettled(page, path);
      const email = page.locator('[data-testid="shell-privacy-notice"] a');
      await expect(email).toBeVisible();

      const overlaps: string[] = [];
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await settleFrames(page, 2, `the frames after the resize to ${width}px`);
        const edges = await email.evaluate((link) => {
          const button = document.querySelector('.to-top-btn') as HTMLElement;
          const lines = [...link.getClientRects()];
          return {
            lines: lines.length,
            right: Math.max(...lines.map((line) => line.right)),
            column: button.getBoundingClientRect().left,
          };
        });
        if (edges.right > edges.column || edges.lines !== 1) {
          overlaps.push(
            `${width}px: ${edges.lines} line, ends at ${Math.round(edges.right)}, button starts at ${Math.round(edges.column)}`,
          );
        }
      }
      expect(overlaps, 'the address stays on one line and ends before the button').toEqual([]);
    });
  }
});
