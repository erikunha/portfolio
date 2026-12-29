import { horizontalOverflow, settleFrames, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import {
  DEFAULT_TEXT,
  DOUBLE_TEXT,
  HOME_PATHS,
  openAt,
  setTextSize,
} from '@/tests/e2e/_helpers/large-text';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.PHONE_WIDE,
  WIDTH.BAR_STEP_EDGE,
];
const LARGEST_TEXT = DOUBLE_TEXT;
const TEXT_SIZES = [125, 150, 175, LARGEST_TEXT];
const HEIGHT = 800;

function cutText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const screen = document.documentElement.clientWidth;
    const scrolls = /auto|scroll/;
    const rightEdge = (from: Element) => {
      let edge = screen;
      for (let node: Element | null = from; node && node !== document.body; ) {
        const style = getComputedStyle(node);
        if (scrolls.test(style.overflowX) || style.textOverflow === 'ellipsis') return null;
        if (style.overflowX !== 'visible' || style.contentVisibility === 'auto') {
          edge = Math.min(edge, node.getBoundingClientRect().right);
        }
        node = node.parentElement;
      }
      return edge;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = new Set<string>();
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const parent = text.parentElement;
      if (!parent || !text.textContent?.trim() || parent.offsetWidth <= 1) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const edge = rightEdge(parent);
      if (edge === null) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const past = Math.max(0, ...[...range.getClientRects()].map((rect) => rect.right - edge));
      if (past > 1) {
        found.add(`${Math.round(past)}px ${parent.className}: ${text.textContent.trim()}`);
      }
    }
    return [...found].slice(0, 12);
  });
}

function needlesslyBrokenWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const room = (from: Element) => {
      let node = from;
      while (getComputedStyle(node).display === 'inline' && node.parentElement) {
        node = node.parentElement;
      }
      const style = getComputedStyle(node);
      return node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = new Set<string>();
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const parent = text.parentElement;
      if (!parent?.closest('p, h2, h3, h4') || parent.offsetWidth <= 1) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      for (const word of text.textContent?.matchAll(/[^\s-]+/g) ?? []) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
        const lines = new Set(rects.map((rect) => Math.round(rect.top)));
        if (lines.size < 2) continue;
        const whole = rects.reduce((sum, rect) => sum + rect.width, 0);
        const available = room(parent);
        if (whole <= available / 2) {
          found.add(`${word[0]} ${Math.round(whole)}px in ${Math.round(available)}px`);
        }
      }
    }
    return [...found].slice(0, 12);
  });
}

for (const width of WIDTHS) {
  for (const path of HOME_PATHS) {
    test(`no content runs past the right edge as text grows at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, { width, height: HEIGHT }, path, DEFAULT_TEXT);
      for (const percent of TEXT_SIZES) {
        await setTextSize(page, percent);
        expect.soft(await horizontalOverflow(page), `overflow at ${percent}%`).toEqual([]);
        expect.soft(await cutText(page), `cut text at ${percent}%`).toEqual([]);
        expect.soft(await needlesslyBrokenWords(page), `broken words at ${percent}%`).toEqual([]);
      }
    });
  }
}

for (const path of HOME_PATHS) {
  test(`the introduction has the width of its panel at the largest text on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, { width: WIDTH.PHONE_NARROW, height: HEIGHT }, path, LARGEST_TEXT);

    const share = await page.evaluate(() => {
      const content = (selector: string) => {
        const node = document.querySelector(selector);
        if (!node) return 0;
        const style = getComputedStyle(node);
        return node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      };
      return content('.ab-prose') / content('.ab-text');
    });

    expect(share).toBe(1);
  });
}

function barLayout(page: Page): Promise<{ dock: number; titleBar: number }> {
  return page.evaluate(() => {
    const height = (selector: string) =>
      Math.round(document.querySelector(selector)?.getBoundingClientRect().height ?? -1);
    return { dock: height('.dock'), titleBar: height('.mobile-title-bar') };
  });
}

for (const path of HOME_PATHS) {
  test(`the bars at the ${VIEWPORTS.BAR_STEP_EDGE.width}px by ${VIEWPORTS.BAR_STEP_EDGE.height}px step edge lay out as one pixel inside it on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, VIEWPORTS.BAR_STEP_EDGE, path, LARGEST_TEXT);
    const atTheEdge = await barLayout(page);
    await page.setViewportSize({
      width: VIEWPORTS.BAR_STEP_EDGE.width - 1,
      height: VIEWPORTS.BAR_STEP_EDGE.height - 1,
    });
    await settleFrames(page);

    expect(atTheEdge).toEqual(await barLayout(page));
  });
}
