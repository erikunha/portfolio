import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const PATHS = ['/', '/pt'] as const;
const VIEWPORT_HEIGHT = 900;
const NARROW_TABLET_PHONES = [460, 490] as const;
const SIZES = [
  {
    text: '100%',
    widths: [
      WIDTH.PHONE_NARROW,
      WIDTH.PHONE_ANDROID,
      WIDTH.PHONE,
      WIDTH.PHONE_LARGE,
      WIDTH.PHONE_ANDROID_LARGE,
      WIDTH.PHONE_MAX,
      ...NARROW_TABLET_PHONES,
      WIDTH.TABLET_SMALL,
      WIDTH.TABLET,
    ],
  },
  { text: '125%', widths: [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.DESKTOP] },
  { text: '150%', widths: [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.DESKTOP] },
  {
    text: '200%',
    widths: [
      WIDTH.PHONE_NARROW,
      WIDTH.PHONE,
      WIDTH.PHONE_ANDROID_LARGE,
      WIDTH.TABLET_SMALL,
      WIDTH.TABLET,
      WIDTH.LAPTOP,
      WIDTH.DESKTOP,
    ],
  },
] as const;

function heroFaults(page: Page) {
  return page
    .locator('.hero-frame:visible .hero-bio, .hero-frame:visible .hero-mobile-content')
    .evaluate((column) => {
      const word = /[^ \t\n\-‐-―]+-?/g;
      const skipped = '.sr-only, [hidden], .hero-boot-mobile';
      const split: string[] = [];
      const outside: string[] = [];
      let measured = 0;
      const edges = (element: Element) => {
        const style = getComputedStyle(element);
        return (
          Number.parseFloat(style.paddingLeft) +
          Number.parseFloat(style.paddingRight) +
          Number.parseFloat(style.borderLeftWidth) +
          Number.parseFloat(style.borderRightWidth)
        );
      };
      const columnWidth = column.getBoundingClientRect().width - edges(column);
      const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.closest(skipped) || parent.getClientRects().length === 0) continue;
        const own = parent.closest('.stat-tile, .hero-actions > a') ?? column;
        const box = own.getBoundingClientRect();
        for (const match of (node.textContent ?? '').matchAll(word)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
          if (rects.length === 0) continue;
          measured += 1;
          const wordWidth = rects.reduce((sum, rect) => sum + rect.width, 0);
          const room = columnWidth - (own === column ? 0 : edges(own));
          const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
          const oneToken = own.matches('.hero-actions > a');
          if (lines > 1 && (oneToken || wordWidth <= room)) split.push(match[0]);
          if (rects.some((rect) => rect.right > box.right + 1 || rect.left < box.left - 1)) {
            outside.push(match[0]);
          }
        }
      }
      const middle = (rect: DOMRect) => rect.top + rect.height / 2;
      const alone: string[] = [];
      for (const link of column.querySelectorAll('.hero-actions > a')) {
        let letter: DOMRect | undefined;
        let arrow: DOMRect | undefined;
        const texts = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
          for (const match of (node.textContent ?? '').matchAll(/\S/g)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + 1);
            const rect = [...range.getClientRects()].find((box) => box.width > 1);
            if (match[0] === '↗') arrow = rect;
            else if (!arrow) letter = rect ?? letter;
          }
        }
        if (arrow && letter && Math.abs(middle(arrow) - middle(letter)) > letter.height / 2) {
          alone.push(link.textContent ?? '');
        }
      }
      return { split, outside, alone, measured };
    });
}

for (const { text, widths } of SIZES) {
  for (const path of PATHS) {
    for (const width of widths) {
      test(`${path} keeps every hero word whole and in its own box at ${width} with the text at ${text}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, path);
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
        }, text);

        const faults = await heroFaults(page);

        expect(faults.measured, 'the hero words were not measured').toBeGreaterThan(0);
        expect(
          faults.split,
          'a button word, or a word that fits the column, runs over two lines',
        ).toEqual([]);
        expect(faults.alone, 'a button arrow sits alone on its line').toEqual([]);
        expect(
          faults.outside,
          'these words paint over a neighbour: they leave their tile, button or column',
        ).toEqual([]);
      });
    }
  }
}
