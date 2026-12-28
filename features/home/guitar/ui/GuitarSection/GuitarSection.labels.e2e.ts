import { dawMixer } from '@/content/daw-mixer';
import { SITE_LOCALE } from '@/content/site-locale';
import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 900;
const PHONES = [WIDTH.PHONE_NARROW, WIDTH.PHONE];
const FOLDED_PHONE_PX = 344;
const SMALL_ANDROID_PHONE_PX = 350;
const TOUCH_WIDTHS = [
  WIDTH.PHONE_NARROW,
  FOLDED_PHONE_PX,
  SMALL_ANDROID_PHONE_PX,
  WIDTH.PHONE_ANDROID,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
];
const WIDTHS = [...PHONES, WIDTH.TABLET, WIDTH.DESKTOP, WIDTH.DESKTOP_FULL_HD];
const PAGES = [
  { path: '/', locale: SITE_LOCALE.en },
  { path: '/pt', locale: SITE_LOCALE.pt },
];
const RUNNING_TEXT = '.guitar-influences';

const terminalTexts = (locale: (typeof PAGES)[number]['locale']) =>
  dawMixer[locale].channels
    .flatMap((channel) => channel.terminalLines ?? [])
    .map((line) => line.replaceAll('**', ''));

for (const { name, touch, widths } of [
  { name: 'a phone', touch: true, widths: TOUCH_WIDTHS },
  { name: 'a window', touch: false, widths: WIDTHS },
]) {
  test.describe(`the guitar section labels on ${name} @cross-browser`, () => {
    test.use({ hasTouch: touch, isMobile: touch });

    for (const { path, locale } of PAGES) {
      for (const width of widths) {
        test(`${path} keeps each label on its own single line at ${width}`, async ({ page }) => {
          await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
          await gotoSettled(page, path);
          const section = page.locator('#sec-guitar');
          await scrollToCenter(section);

          const labels = await section.evaluate(
            (root, { running, terminal }) => {
              const skipped = `.sr-only, .mixer-skip-link, [hidden], ${running}`;
              const lines = new Map<Element, { boxes: DOMRect[]; text: string }>();
              const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                let block = node.parentElement;
                if (!block || block.closest(skipped) || !node.textContent?.trim()) continue;
                if (!block.checkVisibility({ visibilityProperty: true })) continue;
                while (block.parentElement && getComputedStyle(block).display === 'inline') {
                  block = block.parentElement;
                }
                if (terminal.includes(block.textContent ?? '')) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                const boxes = [...range.getClientRects()].filter((rect) => rect.width > 1);
                if (boxes.length === 0) continue;
                const entry = lines.get(block) ?? { boxes: [], text: block.textContent ?? '' };
                entry.boxes.push(...boxes);
                lines.set(block, entry);
              }
              const wrapped: string[] = [];
              for (const { boxes, text } of lines.values()) {
                const rows: DOMRect[] = [];
                for (const box of boxes) {
                  const middle = box.top + box.height / 2;
                  if (!rows.some((row) => middle > row.top && middle < row.bottom)) rows.push(box);
                }
                if (rows.length > text.trim().split('\n').length) wrapped.push(text.trim());
              }
              return { measured: lines.size, wrapped };
            },
            { running: RUNNING_TEXT, terminal: terminalTexts(locale) },
          );

          expect(labels.measured, 'the labels were not measured').toBeGreaterThan(1);
          expect(labels.wrapped, 'these labels need a second line').toEqual([]);
        });
      }
    }
  });
}

const SPACED = [
  { selector: '[data-testid="session-header-mobile"]', em: 0.14, touch: true, width: WIDTH.PHONE },
  { selector: '[data-testid="session-header"]', em: 0.14, touch: false, width: WIDTH.DESKTOP },
];

test.describe('the mixer at normal text @cross-browser', () => {
  for (const { selector, em, touch, width } of SPACED) {
    test.describe(selector, () => {
      test.use({ hasTouch: touch, isMobile: touch });

      test('keeps its letter spacing', async ({ page }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, '/');
        const target = page.locator(selector).first();
        await scrollToCenter(target);
        const ratio = await target.evaluate((node) => {
          const style = getComputedStyle(node);
          return Number.parseFloat(style.letterSpacing) / Number.parseFloat(style.fontSize);
        });
        expect(ratio).toBeCloseTo(em, 2);
      });
    });
  }

  for (const { path } of PAGES) {
    test(`${path} reads the level unit aloud while the column header shows it`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: WIDTH.DESKTOP, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      const level = page.locator('#sec-guitar .daw-channel-level').first();
      await scrollToCenter(level);
      expect(await level.ariaSnapshot()).toContain('dB');
      await expect(level.locator('.dbUnit')).toHaveCSS('clip-path', 'inset(50%)');
    });
  }
});
