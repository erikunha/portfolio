import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 900;
const WIDTHS = [WIDTH.TABLET, 1024, WIDTH.DESKTOP, 1920];

for (const path of ['/', '/pt']) {
  for (const width of WIDTHS) {
    test(`${path} shows every track description whole at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      const mixer = page.getByTestId('daw-mixer-desktop');
      await mixer.scrollIntoViewIfNeeded();

      const descriptions = mixer.getByTestId('mixer-desc');
      expect(await descriptions.count()).toBeGreaterThan(0);
      const cut = await descriptions.evaluateAll((nodes) =>
        nodes
          .filter((node) => node.scrollWidth > node.clientWidth + 1 || node.clientHeight === 0)
          .map((node) => node.textContent),
      );

      expect(cut, 'a description cut with an ellipsis cannot be read anywhere').toEqual([]);
    });
  }
}
