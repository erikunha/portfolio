import { FULL_SWEEP_WIDTHS } from './_helpers/geometry';
import { gotoSettled } from './_helpers/streamed';
import { expect, type Page, test } from './_helpers/test';

const ROUTES = ['/', '/pt'];
const VIEWPORT_HEIGHT = 900;
const LOCATION_SELECTOR = '.career-location';
const UNIT_SELECTORS = ['.career-location', '.career-place', '.career-mode', '.career-period'];

const OVERFLOW_TOLERANCE_PX = 1;

function overflowing(page: Page): Promise<string[]> {
  return page.locator('.career-head').evaluateAll(
    (heads, tolerance) =>
      heads.flatMap((head) => {
        const edge = head.getBoundingClientRect().right + tolerance;
        const location = head.querySelector('.career-location');
        const spills = location && location.getBoundingClientRect().right > edge;
        return spills ? [location.textContent ?? ''] : [];
      }),
    OVERFLOW_TOLERANCE_PX,
  );
}

function splitUnits(page: Page): Promise<string[]> {
  return page.locator('.career-head').evaluateAll((heads, unitSelectors) => {
    const split: string[] = [];
    const range = document.createRange();
    const unitSplits = (root: Element): boolean => {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if ((n as Text).data.trim().length > 0) nodes.push(n as Text);
      }
      const rects: DOMRect[] = [];
      for (const node of nodes) {
        for (let at = 0; at < node.data.length; at += 1) {
          if (node.data[at]?.trim() === '') continue;
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          rects.push(range.getBoundingClientRect());
        }
      }
      const first = rects[0];
      if (!first) return false;
      const sameLine = (rect: DOMRect) => rect.top < first.bottom && rect.bottom > first.top;
      const textWraps = rects.some((rect) => !sameLine(rect));
      const iconWraps = Array.from(root.querySelectorAll('svg')).some(
        (icon) => icon.getBoundingClientRect().top >= first.bottom,
      );
      return textWraps || iconWraps;
    };
    for (const head of heads) {
      for (const selector of unitSelectors) {
        const unit = head.querySelector(selector);
        if (unit?.textContent && unitSplits(unit)) split.push(unit.textContent);
      }
    }
    return split;
  }, UNIT_SELECTORS);
}

for (const path of ROUTES) {
  for (const width of FULL_SWEEP_WIDTHS) {
    test(`${path} career place, work mode and dates never wrap inside a unit at ${width}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      await expect(page.locator(LOCATION_SELECTOR).first()).toBeVisible();
      expect(
        await splitUnits(page),
        'a place, a work mode or a date range stays on one line; lines break between units',
      ).toEqual([]);
      expect(
        await overflowing(page),
        'the place and the mode unit fits inside the line box and never spills past it',
      ).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        'the page never scrolls sideways',
      ).toBe(true);
    });
  }
}
