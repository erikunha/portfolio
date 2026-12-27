import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const LARGE_ROOT_TEXT = '200%';
const VIEWPORT_HEIGHT = 900;
const WIDTHS = [WIDTH.DESKTOP, WIDTH.TABLET, WIDTH.PHONE, WIDTH.PHONE_NARROW];

for (const path of ['/', '/pt']) {
  for (const width of WIDTHS) {
    test(`${path} keeps the hero words inside their column at ${width} with the text at 200%`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size;
      }, LARGE_ROOT_TEXT);

      const spills = await page
        .locator('.hero-frame:visible .hero-bio, .hero-frame:visible .hero-mobile-content')
        .evaluate((column) => {
          const limit = column.getBoundingClientRect().right;
          const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
          const found: string[] = [];
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement?.closest('.sr-only, [hidden]')) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const out = [...range.getClientRects()].some(
              (rect) => rect.width > 1 && rect.right > limit + 1,
            );
            if (out) found.push(node.textContent?.trim() ?? '');
          }
          return found;
        });

      expect(spills, 'these words run over the boot text or out of the page').toEqual([]);
    });
  }
}
