import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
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
      await scrollToCenter(descriptions.first());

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
      await scrollToCenter(rows.first());

      const counts = await rows.evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length),
      );

      expect(counts.length).toBeGreaterThan(0);
      expect(new Set(counts)).toEqual(new Set([columns]));
    });
  }
}

for (const text of ['150%', '200%']) {
  for (const path of ['/', '/pt']) {
    for (const width of [WIDTH.PHONE_NARROW, ...WIDTHS]) {
      test(`${path} keeps every receipt whole and readable at ${width} with the text at ${text}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, path);
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
        }, text);
        const rows = page.locator('.project-receipts:visible li');
        await scrollToCenter(rows.first());

        const faults = await rows.evaluateAll(
          (nodes, readableEms) =>
            nodes.flatMap((row) => {
              const found: string[] = [];
              const edge = row.getBoundingClientRect();
              const style = getComputedStyle(row);
              const room =
                row.clientWidth -
                Number.parseFloat(style.paddingLeft) -
                Number.parseFloat(style.paddingRight);
              const painted = [...row.children].map((cell) => {
                const range = document.createRange();
                range.selectNodeContents(cell);
                return { cell, rects: [...range.getClientRects()].filter((r) => r.width > 1) };
              });
              for (const [index, { cell, rects }] of painted.entries()) {
                const name = cell.textContent?.slice(0, 20) ?? '';
                if (rects.some((r) => r.right > edge.right + 1 || r.left < edge.left - 1)) {
                  found.push(`${name}: leaves its row`);
                }
                const overlaps = painted
                  .slice(index + 1)
                  .some((other) =>
                    rects.some((a) =>
                      other.rects.some(
                        (b) =>
                          a.left < b.right - 1 &&
                          b.left < a.right - 1 &&
                          a.top < b.bottom - 2 &&
                          b.top < a.bottom - 2,
                      ),
                    ),
                  );
                if (overlaps) found.push(`${name}: paints over the next cell`);
              }
              for (const cell of row.querySelectorAll('.receipt-metric, .receipt-value')) {
                const text = cell.firstChild;
                if (!text || text.nodeType !== Node.TEXT_NODE) continue;
                for (const match of (text.textContent ?? '').matchAll(/\S+/g)) {
                  const range = document.createRange();
                  range.setStart(text, match.index);
                  range.setEnd(text, match.index + match[0].length);
                  const rects = [...range.getClientRects()].filter((r) => r.width > 1);
                  const lines = new Set(rects.map((r) => Math.round(r.top))).size;
                  const wide = rects.reduce((sum, r) => sum + r.width, 0);
                  if (lines > 1 && wide <= room) found.push(`${match[0]}: runs over two lines`);
                }
              }
              const description = row.querySelector('.receipt-context');
              if (description) {
                const size = Number.parseFloat(getComputedStyle(description).fontSize);
                const needed = Math.min(readableEms * size, room - 1);
                if (description.getBoundingClientRect().width < needed) {
                  found.push('the description is squeezed');
                }
              }
              return found;
            }),
          MIN_READABLE_EMS,
        );

        expect(faults).toEqual([]);
      });
    }
  }
}
