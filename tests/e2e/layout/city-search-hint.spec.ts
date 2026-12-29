import { cutText } from '@/tests/e2e/_helpers/cut-text';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { injectCss, TEXT_SPACING_STYLE } from '@/tests/e2e/_helpers/inject-css';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const CLASSIC_SCROLLBAR_PX = 15;
const WHOLE_PIXEL_LETTERS = '* { letter-spacing: calc(0.12em + 0.4px) !important; }';
const { width: narrowest, height } = VIEWPORTS.PHONE_NARROW;

for (const path of PUBLIC_ROUTES.home) {
  for (const width of [narrowest, narrowest - CLASSIC_SCROLLBAR_PX]) {
    test(`${path} shows the whole city search hint at ${width} with letters as wide as Linux draws them`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await injectCss(page, TEXT_SPACING_STYLE);
      await injectCss(page, WHOLE_PIXEL_LETTERS);
      await renderEverything(page);
      await expect(page.locator('.ctz-input').first()).toBeVisible();

      expect((await cutText(page)).filter((text) => text.startsWith('input.ctz-input'))).toEqual(
        [],
      );
    });
  }
}
