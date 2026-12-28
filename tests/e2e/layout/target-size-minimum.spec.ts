import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const WCAG_MINIMUM_TARGET_PX = 24;
const STANDALONE_LINKS: Record<string, string> = {
  '/': '#sec-live-metrics .measured-heading a',
  '/design-system/components': '.component-nav a',
};

test.describe('standalone links are at least 24px tall with a mouse (WCAG 2.5.8)', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

  for (const [path, selector] of Object.entries(STANDALONE_LINKS)) {
    test(`${path}: ${selector}`, async ({ page }) => {
      await gotoSettled(page, path);
      const links = page.locator(selector);
      const count = await links.count();
      expect(count, `${selector} matched no link on ${path}`).toBeGreaterThan(0);
      const short: string[] = [];
      let measured = 0;
      for (let index = 0; index < count; index += 1) {
        const link = links.nth(index);
        if (!(await link.isVisible())) continue;
        measured += 1;
        await scrollToCenter(link);
        const box = await link.boundingBox();
        if (!box || box.height < WCAG_MINIMUM_TARGET_PX) {
          short.push(`${(await link.textContent())?.trim().slice(0, 24)}: ${box?.height ?? 0}px`);
        }
      }
      expect(measured, `no visible ${selector} link on ${path} was measured`).toBeGreaterThan(0);
      expect(short, `a standalone link on ${path} is shorter than 24px`).toEqual([]);
    });
  }
});
