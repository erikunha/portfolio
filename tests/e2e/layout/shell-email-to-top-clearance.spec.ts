import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 700;
const START_STEP_PX = 4;

const WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_SMALL,
  WIDTH.PHONE_ANDROID,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.PHONE_MAX,
  WIDTH.TABLET_SMALL,
  WIDTH.BELOW_TABLET,
] as const;

test.describe('the privacy email stays out of the back-to-top column', {
  tag: '@cross-browser',
}, () => {
  test.use({ isMobile: true, hasTouch: true });

  for (const width of WIDTHS) {
    test(`at ${width}px, wherever on the line the address starts`, async ({ page }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await freezeMotion(page);
      await gotoSettled(page, '/');
      const email = page.locator('[data-testid="shell-privacy-notice"] a');
      await expect(email).toBeVisible();
      await settleFrames(page, 2, 'the frames after the page settles');

      const result = await email.evaluate((link, step) => {
        const button = document.querySelector('.to-top-btn') as HTMLElement;
        const column = button.getBoundingClientRect().left;
        const address = link.parentElement as HTMLElement;
        const line = address.parentElement as HTMLElement;
        const lead = document.createElement('span');
        lead.style.display = 'inline-block';
        line.replaceChildren(lead, address);
        const places = new Set<string>();
        const covered: string[] = [];
        for (let offset = 0; offset < line.clientWidth; offset += step) {
          lead.style.width = `${offset}px`;
          const boxes = [...link.getClientRects()];
          const right = Math.max(...boxes.map((box) => box.right));
          const place = link.getBoundingClientRect();
          places.add(`${Math.round(place.left)}:${Math.round(place.top)}`);
          if (boxes.length !== 1 || right > column) {
            covered.push(
              `after ${offset}px: ${boxes.length} line, ends at ${Math.round(right)}, button starts at ${Math.round(column)}`,
            );
          }
        }
        return { places: places.size, covered };
      }, START_STEP_PX);

      expect(result.places, 'the address moved with the text before it').toBeGreaterThan(1);
      expect(result.covered, 'the address stays whole and ends before the button').toEqual([]);
    });
  }
});
