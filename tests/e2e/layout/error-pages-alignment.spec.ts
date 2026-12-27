import { CORE_WIDTHS } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const ROUTES = ['/this-route-does-not-exist', '/pt/rota-que-nao-existe'];
const VIEWPORT_HEIGHT = 900;
const EDGE_TOLERANCE_PX = 1;
const TARGET_PROBE = 'var(--spacing-target)';

function readCenters(page: Page): Promise<{ main: number; blocks: number[] }> {
  return page.evaluate(() => {
    const center = (node: Element) => {
      const box = node.getBoundingClientRect();
      return box.left + box.width / 2;
    };
    const main = document.querySelector('main');
    if (!main) throw new Error('missing main');
    return {
      main: center(main),
      blocks: [...main.querySelectorAll('h1, .err-sentence, .err-asked')].map(center),
    };
  });
}

for (const path of ROUTES) {
  for (const width of CORE_WIDTHS) {
    test.describe(`${path} at ${width}`, { tag: '@cross-browser' }, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, path);
      });

      test('every block shares one centre line', async ({ page }) => {
        const centers = await readCenters(page);
        expect(centers.blocks.length, 'title, sentence and address line').toBe(3);
        for (const center of centers.blocks) {
          expect(Math.abs(center - centers.main)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
        }
      });

      test('every way out is at least one touch target tall and wide', async ({ page }) => {
        const boxes = await page.evaluate((probe) => {
          const reference = document.createElement('div');
          reference.style.cssText = `position:absolute;width:${probe};height:${probe}`;
          document.body.append(reference);
          const target = reference.getBoundingClientRect().width;
          reference.remove();
          const controls = [...document.querySelectorAll('main .err-say')].map((control) => {
            const box = control.getBoundingClientRect();
            return {
              name: control.textContent?.trim() ?? '',
              width: box.width,
              height: box.height,
            };
          });
          return { target, controls };
        }, TARGET_PROBE);
        expect(boxes.target).toBeGreaterThan(0);
        for (const control of boxes.controls) {
          expect(control.height, `${control.name} height`).toBeGreaterThanOrEqual(boxes.target);
          expect(control.width, `${control.name} width`).toBeGreaterThanOrEqual(boxes.target);
        }
      });
    });
  }
}
