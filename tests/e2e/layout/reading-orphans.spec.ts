import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';
import {
  lastLineOrphans,
  ORPHAN_MAX_CHARS,
  renderEverything,
  WORD_VIEWPORTS,
} from '@/tests/e2e/_helpers/words';

const READING_ROUTES = ['/cv', '/pt/cv', '/summary', '/pt/summary'] as const;
const READING_SCOPE = 'main';
const PRINT_VIEWPORT = VIEWPORTS.A4_PRINT;
const ENVIRONMENTS = [
  { name: 'phone', touch: { isMobile: true, hasTouch: true } },
  { name: 'narrow desktop window', touch: { isMobile: false, hasTouch: false } },
] as const;

for (const environment of ENVIRONMENTS) {
  test.describe(`reading views never end a block on a lone short token on a ${environment.name}`, {
    tag: '@cross-browser',
  }, () => {
    test.use(environment.touch);

    for (const route of READING_ROUTES) {
      for (const viewport of WORD_VIEWPORTS) {
        test(`${route} at ${viewport.width}px`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await freezeMotion(page);
          await gotoSettled(page, route);
          await renderEverything(page);
          expect(
            await lastLineOrphans(page, READING_SCOPE),
            `a year, a level or a short word of ${ORPHAN_MAX_CHARS} characters or fewer stays with the word before it`,
          ).toEqual([]);
        });
      }
    }
  });
}

test.describe('reading views in print', { tag: '@cross-browser' }, () => {
  for (const route of READING_ROUTES) {
    test(`${route} keeps a short last token with the word before it`, async ({ page }) => {
      await page.setViewportSize(PRINT_VIEWPORT);
      await freezeMotion(page);
      await gotoSettled(page, route);
      await page.emulateMedia({ media: 'print' });
      expect(await lastLineOrphans(page, READING_SCOPE)).toEqual([]);
    });
  }
});
