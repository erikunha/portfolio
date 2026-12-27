import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { expect, test } from '@/tests/e2e/_helpers/test';

const DESKTOP_WIDTHS = [WIDTH.DESKTOP, WIDTH.DESKTOP_WIDE] as const;
const HOMES = ['/', '/pt'] as const;
const VIEWPORT_HEIGHT = 800;
const SUBPIXEL_PX = 1;

for (const path of HOMES) {
  for (const width of DESKTOP_WIDTHS) {
    test(`${path} at ${width}px keeps each sitemap folder head inside its column`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await page.goto(path);
      const groups = page.locator('.sitemap .sm-group');
      await groups.first().scrollIntoViewIfNeeded();
      const outside = await groups.evaluateAll(
        (columns, slack) =>
          columns.flatMap((column) => {
            const bounds = column.getBoundingClientRect();
            return [...column.querySelectorAll('.sm-dir, .sm-count')]
              .filter((part) => part.getBoundingClientRect().right > bounds.right + slack)
              .map((part) => part.textContent);
          }),
        SUBPIXEL_PX,
      );
      expect(await groups.count()).toBeGreaterThan(0);
      expect(outside).toEqual([]);
    });
  }
}
