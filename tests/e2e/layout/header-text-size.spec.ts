import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const BAR_ROWS = ['.dock > :is(a, button)', '.mobile-title-bar :is(a, button)'];

for (const width of [WIDTH.PHONE, WIDTH.PHONE_COMPACT, WIDTH.PHONE_NARROW]) {
  for (const path of ['/', '/pt']) {
    test(`at normal text size the phone bars hold one row at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoSettled(page, path);
      for (const bar of BAR_ROWS) {
        const centres = await page.locator(bar).evaluateAll((controls) =>
          controls.map((control) => {
            const box = control.getBoundingClientRect();
            return Math.round(box.top + box.height / 2);
          }),
        );
        expect(centres.length).toBeGreaterThan(0);
        expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(1);
      }
    });
  }
}
