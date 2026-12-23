import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 800;
const SUBPIXEL_TOLERANCE_PX = 1;
const ROUTES = ['/', '/pt'] as const;
const WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE_SMALL, WIDTH.PHONE_ANDROID, WIDTH.PHONE];

test.describe('hero stat tile labels', () => {
  for (const route of ROUTES) {
    for (const width of WIDTHS) {
      test(`${route} keeps every stat label inside its tile at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, route);

        const tiles = await page.locator('.hero-stats > div').evaluateAll((els) =>
          els.map((tile) => {
            const frame = tile.getBoundingClientRect();
            const label = tile.querySelector('.stat-tile-label');
            const range = document.createRange();
            if (label) range.selectNodeContents(label);
            const past = Math.max(
              0,
              ...[...range.getClientRects()].map((rect) => rect.right - frame.right),
            );
            return { text: label?.textContent ?? '', past };
          }),
        );

        expect(tiles.length).toBeGreaterThan(0);
        for (const { text, past } of tiles) {
          expect(
            past,
            `"${text}" runs ${past}px past its stat tile at ${width}px on ${route}`,
          ).toBeLessThanOrEqual(SUBPIXEL_TOLERANCE_PX);
        }
      });
    }
  }
});
