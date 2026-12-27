import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 900;
const TEXT_SIZES = ['100%', '125%', '150%', '200%'] as const;
const WIDTHS = [WIDTH.TABLET, WIDTH.LAPTOP, WIDTH.DESKTOP, WIDTH.DESKTOP_FULL_HD];

for (const text of TEXT_SIZES) {
  for (const path of ['/', '/pt']) {
    for (const width of WIDTHS) {
      test(`${path} shows the whole mixer at ${width} with the text at ${text}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, path);
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
        }, text);
        const mixer = page.getByTestId('daw-mixer-desktop');
        await mixer.scrollIntoViewIfNeeded();

        const descriptions = mixer.getByTestId('mixer-desc');
        expect(await descriptions.count()).toBeGreaterThan(0);
        const cut = await mixer.evaluate((root) => {
          const found: string[] = [];
          const edge = root.getBoundingClientRect();
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            if (!parent || parent.closest('.sr-only, .mixer-skip-link, [hidden]')) continue;
            let clip: Element = parent;
            while (clip !== root && getComputedStyle(clip).overflowX === 'visible') {
              clip = clip.parentElement ?? root;
            }
            const limit = Math.min(clip.getBoundingClientRect().right, edge.right);
            const range = document.createRange();
            range.selectNodeContents(node);
            if (
              [...range.getClientRects()].some((rect) => rect.width > 1 && rect.right > limit + 1)
            ) {
              found.push(node.textContent?.trim() ?? '');
            }
          }
          for (const control of root.querySelectorAll('button, input, [role="slider"]')) {
            const box = control.getBoundingClientRect();
            if (box.width > 1 && box.right > edge.right + 1) {
              found.push(control.getAttribute('aria-label') ?? control.textContent ?? '');
            }
          }
          return found;
        });

        expect(cut, 'these words and controls are cut off by the edge that clips them').toEqual([]);
      });
    }
  }
}
