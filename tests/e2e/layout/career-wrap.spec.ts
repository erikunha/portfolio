import { FULL_SWEEP_WIDTHS, horizontalOverflow } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const ROUTES = ['/', '/pt'];
const VIEWPORT_HEIGHT = 900;
const LOCATION_SELECTOR = '.career-location';
const UNIT_SELECTORS = ['.career-place', '.career-mode', '.career-period'];

const OVERFLOW_TOLERANCE_PX = 1;
const LINE_TOLERANCE_PX = 1;
const FIRST_ROW_ARIA_TEXT = {
  '/': 'New York, US, remote',
  '/pt': 'Nova York, EUA, remoto',
};

function metaLines(page: Page): Promise<{ ownLine: boolean[]; sizes: string[][] }> {
  return page.locator('.career-head').evaluateAll((heads, tolerance) => {
    const ownLine = heads.map((head) => {
      const title = head.querySelector('.career-role')?.getBoundingClientRect();
      const meta = head.querySelector('.career-meta')?.getBoundingClientRect();
      return Boolean(title && meta && meta.top >= title.bottom - tolerance);
    });
    const sizes = heads.map((head) =>
      Array.from(head.querySelectorAll('.career-place, .career-mode, .career-period')).map(
        (unit) => getComputedStyle(unit).fontSize,
      ),
    );
    return { ownLine, sizes };
  }, LINE_TOLERANCE_PX);
}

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

function credentialTextPastItsRow(page: Page): Promise<string[]> {
  return page.locator('.career-tag-list li').evaluateAll(
    (rows, tolerance) =>
      rows.flatMap((row) => {
        const edge = row.getBoundingClientRect().right + tolerance;
        const text = document.createRange();
        text.selectNodeContents(row);
        const past = Array.from(text.getClientRects()).some((rect) => rect.right > edge);
        return past ? [row.textContent ?? ''] : [];
      }),
    OVERFLOW_TOLERANCE_PX,
  );
}

for (const path of ROUTES) {
  test(`${path} credential rows keep their text inside the row at every width`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await gotoSettled(page, path);
    const rows = page.locator('.career-tag-list li');
    await scrollToCenter(rows.first());
    await expect(rows.first()).toBeVisible();
    for (const width of FULL_SWEEP_WIDTHS) {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      expect(await credentialTextPastItsRow(page), `text past its row at ${width}px`).toEqual([]);
    }
  });

  for (const width of FULL_SWEEP_WIDTHS) {
    test(`${path} career place, work mode and dates never wrap inside a unit at ${width}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      await expect(page.locator(LOCATION_SELECTOR).first()).toBeVisible();
      expect(
        await splitUnits(page),
        'a place, a work mode or a date range stays on one line; lines break between units, and the place may wrap away from its mode at the narrowest width',
      ).toEqual([]);
      expect(
        await overflowing(page),
        'the place and the mode unit fits inside the line box and never spills past it',
      ).toEqual([]);
      const lines = await metaLines(page);
      expect(
        lines.ownLine.every(Boolean),
        'the place, mode and dates sit on a line below the title',
      ).toBe(true);
      expect(
        lines.sizes.every((row) => new Set(row).size === 1),
        'place, mode and dates share one font size',
      ).toBe(true);
      expect(
        await page.locator('.career-head').first().ariaSnapshot(),
        'the accessibility tree reads the place, a comma and the mode with no stray space',
      ).toContain(FIRST_ROW_ARIA_TEXT[path as keyof typeof FIRST_ROW_ARIA_TEXT]);
      expect(await horizontalOverflow(page), 'the page never scrolls sideways').toEqual([]);
    });
  }
}
