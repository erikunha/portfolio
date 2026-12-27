import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HEADER_CONTROLS = 'header :is(a, button):visible';
const WIDTHS = [WIDTH.DESKTOP, WIDTH.LAPTOP_NARROW, WIDTH.TABLET, WIDTH.PHONE, WIDTH.PHONE_NARROW];

for (const width of WIDTHS) {
  for (const path of ['/', '/pt']) {
    test(`at twice the text size every header control stays on screen at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoSettled(page, path);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });

      const offScreen = () =>
        page.locator(HEADER_CONTROLS).evaluateAll((controls) => {
          const right = document.documentElement.clientWidth + 1;
          return controls
            .filter((control) => {
              const box = control.getBoundingClientRect();
              return box.left < -1 || box.right > right;
            })
            .map((control) => control.getAttribute('aria-label') ?? control.textContent);
        });
      await expect.poll(offScreen).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await expect(
        page.getByRole('button', { name: /^(Open menu|Abrir menu)$/ }).filter({ visible: true }),
      ).not.toHaveCount(0);
    });
  }
}

const DOCK_ENTRIES = '.dock > :is(a, button)';
const DOCK_ENTRY_COUNT = 5;
const DOCK_WIDTHS = [WIDTH.TABLET, WIDTH.PHONE, WIDTH.PHONE_NARROW];

for (const width of DOCK_WIDTHS) {
  for (const path of ['/', '/pt']) {
    test(`at twice the text size every bottom bar entry stays on screen at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoSettled(page, path);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });

      await expect(page.locator(DOCK_ENTRIES)).toHaveCount(DOCK_ENTRY_COUNT);
      for (const entry of await page.locator(DOCK_ENTRIES).all()) {
        await expect(entry).toBeInViewport({ ratio: 1 });
      }
    });
  }
}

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
