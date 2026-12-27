import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 900;
const WIDTHS = [WIDTH.PHONE, WIDTH.TABLET, 900, 1024, WIDTH.DESKTOP];
const MIN_READABLE_EMS = 17;
const COLUMNS_AT = [
  { width: WIDTH.PHONE, columns: 2 },
  { width: WIDTH.TABLET, columns: 3 },
  { width: WIDTH.DESKTOP, columns: 4 },
];

for (const path of ['/', '/pt']) {
  for (const width of WIDTHS) {
    test(`${path} gives a receipt description a readable line at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      const descriptions = page.locator('.project-receipts:visible .receipt-context');
      await descriptions.first().scrollIntoViewIfNeeded();

      const measures = await descriptions.evaluateAll((nodes) =>
        nodes.map(
          (node) =>
            node.getBoundingClientRect().width / Number.parseFloat(getComputedStyle(node).fontSize),
        ),
      );

      expect(measures.length).toBeGreaterThan(0);
      expect(
        Math.min(...measures),
        'a description squeezed beside three fixed columns reads a word or two at a time',
      ).toBeGreaterThanOrEqual(MIN_READABLE_EMS);
    });
  }

  for (const { width, columns } of COLUMNS_AT) {
    test(`${path} lays a receipt row out in ${columns} columns at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      const rows = page.locator('.project-receipts:visible li');
      await rows.first().scrollIntoViewIfNeeded();

      const counts = await rows.evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length),
      );

      expect(counts.length).toBeGreaterThan(0);
      expect(new Set(counts)).toEqual(new Set([columns]));
    });
  }
}
