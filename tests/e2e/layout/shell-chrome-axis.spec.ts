import { PHONE_RANGE_WIDTHS } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { openShell, SHELL_SELECTOR } from '@/tests/e2e/_helpers/shell';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 812;
const AXIS_TOLERANCE_PX = 1;
const DOTS_TOLERANCE_PX = 2;
const CHROME = '.shell-chrome';

for (const width of PHONE_RANGE_WIDTHS) {
  test(`the shell window bar centres its labels on the bar axis at ${width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await openShell(page);
    await waitForHydration(page, SHELL_SELECTOR.form);
    const chrome = page.locator(CHROME).first();
    await scrollToCenter(chrome);

    const layout = await chrome.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const padding = Number.parseFloat(getComputedStyle(element).paddingLeft);
      const [dots, ...labels] = [...element.children]
        .map((child) => child.getBoundingClientRect())
        .filter((rect) => rect.width > 0);
      const axis = (box.left + box.right) / 2;
      return {
        dotsOffset: (dots?.left ?? 0) - (box.left + padding),
        labelCount: labels.length,
        labelOffsets: labels.map((label) => Math.abs((label.left + label.right) / 2 - axis)),
        overlaps: labels.some(
          (label) => dots !== undefined && label.top < dots.bottom && label.left < dots.right,
        ),
      };
    });

    expect(layout.labelCount).toBeGreaterThan(0);
    expect(layout.dotsOffset).toBeLessThan(DOTS_TOLERANCE_PX);
    for (const offset of layout.labelOffsets) {
      expect(
        offset,
        'a label shifted off the axis is the dots column stealing room from one side only',
      ).toBeLessThan(AXIS_TOLERANCE_PX);
    }
    expect(layout.overlaps, 'a label runs into the window dots').toBe(false);
  });
}
