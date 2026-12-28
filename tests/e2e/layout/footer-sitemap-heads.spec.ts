import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const DESKTOP_WIDTHS = [WIDTH.DESKTOP, WIDTH.DESKTOP_WIDE] as const;
const HOMES = ['/', '/pt'] as const;
const VIEWPORT_HEIGHT = 800;
const SUBPIXEL_PX = 1;

for (const path of HOMES) {
  for (const width of DESKTOP_WIDTHS) {
    test(`${path} at ${width}px keeps each sitemap folder head readable in its column`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await page.goto(path);
      const groups = page.locator('.sitemap .sm-group');
      await scrollToCenter(groups.first());
      const unreadable = await groups.evaluateAll(
        (columns, slack) =>
          columns.flatMap((column) => {
            const bounds = column.getBoundingClientRect();
            const [dir, count] = [...column.querySelectorAll('.sm-dir, .sm-count')].map((part) => {
              const range = document.createRange();
              range.selectNodeContents(part);
              return { text: part.textContent, box: range.getBoundingClientRect() };
            });
            if (!dir || !count) return ['a folder head without its name or count'];
            const overlaps =
              dir.box.right > count.box.left + slack &&
              count.box.right > dir.box.left + slack &&
              dir.box.bottom > count.box.top + slack &&
              count.box.bottom > dir.box.top + slack;
            const outside = [dir, count]
              .filter((part) => part.box.right > bounds.right + slack)
              .map((part) => `${part.text} leaves its column`);
            return overlaps ? [...outside, `${dir.text} is under ${count.text}`] : outside;
          }),
        SUBPIXEL_PX,
      );
      expect(await groups.count()).toBeGreaterThan(0);
      expect(unreadable).toEqual([]);
    });
  }
}
