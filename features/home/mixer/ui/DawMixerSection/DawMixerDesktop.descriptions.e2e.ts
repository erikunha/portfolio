import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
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
        await scrollToCenter(mixer);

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
          for (const row of root.querySelectorAll('.daw-channel-row:not(.daw-mixer-labels)')) {
            const controls = [
              ...row.querySelectorAll('.daw-channel-knobs, .daw-channel-toggles'),
            ].map((node) => node.getBoundingClientRect());
            const description = row.querySelector('[data-testid="mixer-desc"]');
            const painted = [description?.previousElementSibling, description].flatMap((node) => {
              if (!node) return [];
              const range = document.createRange();
              range.selectNodeContents(node);
              return [...range.getClientRects()].filter((rect) => rect.width > 1);
            });
            const over = painted.some((text) =>
              controls.some(
                (box) =>
                  text.left < box.right - 1 &&
                  box.left < text.right - 1 &&
                  text.top < box.bottom - 1 &&
                  box.top < text.bottom - 1,
              ),
            );
            if (over)
              found.push(`${row.getAttribute('data-testid')}: the name paints over the controls`);
          }
          return found;
        });

        expect(cut, 'these words are cut off or paint over the controls').toEqual([]);
      });
    }
  }
}

const BELOW_TABLET_WINDOW = 700;
const NAME_TO_DESCRIPTION_PX = 4;

for (const path of ['/', '/pt']) {
  test(`${path} keeps each track name close to its description under 768`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a coarse pointer below the md breakpoint shows the phone mixer instead');
    await page.setViewportSize({ width: BELOW_TABLET_WINDOW, height: VIEWPORT_HEIGHT });
    await gotoSettled(page, path);
    const descriptions = page.getByTestId('daw-mixer-desktop').getByTestId('mixer-desc');
    await scrollToCenter(descriptions.first());

    const gaps = await descriptions.evaluateAll((nodes) =>
      nodes.map((node) =>
        Math.round(
          node.getBoundingClientRect().top -
            (node.previousElementSibling?.getBoundingClientRect().bottom ?? 0),
        ),
      ),
    );

    expect(gaps.length).toBeGreaterThan(0);
    expect(new Set(gaps)).toEqual(new Set([NAME_TO_DESCRIPTION_PX]));
  });
}
