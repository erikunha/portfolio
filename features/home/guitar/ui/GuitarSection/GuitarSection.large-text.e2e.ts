import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { fitFaults } from '@/tests/e2e/_helpers/text-fit';

const VIEWPORT_HEIGHT = 900;
const WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.PHONE_ANDROID_LARGE];
const BAR_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.DESKTOP,
];

for (const path of ['/', '/pt']) {
  for (const width of WIDTHS) {
    test(`${path} keeps the rig readable at ${width} with the text at 200% @cross-browser`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      const rig = page.locator('#sec-guitar');
      await scrollToCenter(rig);

      const faults = await rig.evaluate((section) => {
        const found: string[] = [];
        for (const heading of section.querySelectorAll('.guitar-node-heading')) {
          const node = heading.closest('.guitar-node');
          const room = (node?.clientWidth ?? 0) / 2;
          if (heading.getBoundingClientRect().width < room) {
            found.push(`${heading.textContent}: squeezed beside its label`);
          }
        }
        const ticks = [...section.querySelectorAll('.eq-axis-tick')]
          .filter((tick) => getComputedStyle(tick).visibility !== 'hidden')
          .map((tick) => {
            const range = document.createRange();
            range.selectNodeContents(tick);
            return { name: tick.textContent, box: range.getBoundingClientRect() };
          })
          .filter((tick) => tick.box.width > 0);
        for (const [index, tick] of ticks.entries()) {
          const next = ticks[index + 1];
          if (next && tick.box.right > next.box.left) {
            found.push(`${tick.name} runs into ${next.name}`);
          }
        }
        const strip = section.querySelector('.eq-axis')?.getBoundingClientRect();
        for (const tick of ticks) {
          if (tick.box.left < (strip?.left ?? 0) - 1 || tick.box.right > (strip?.right ?? 0) + 1) {
            found.push(`${tick.name} leaves the axis`);
          }
        }
        return { found, ticks: ticks.length };
      });

      expect(faults.ticks, 'the axis labels were not measured').toBeGreaterThan(1);
      expect(faults.found).toEqual([]);
    });
  }
}

const RIG_PARTS = [
  '#sec-guitar > header',
  '#sec-guitar .guitar-signal-panel',
  '#sec-guitar .guitar-pair',
];
const RIG_FRAMES = 'header, .guitar-node, .guitar-signal-panel, .guitar-stat, .guitar-photo';

test.describe('the rig keeps its words and level bars in their boxes @cross-browser', () => {
  for (const path of ['/', '/pt']) {
    for (const width of [...WIDTHS, WIDTH.PHONE_COMPACT]) {
      test(`${path} shows every rig word at ${width} with the text at 200%`, async ({ page }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, path);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });

        for (const selector of RIG_PARTS) {
          const part = page.locator(selector);
          await scrollToCenter(part);
          const faults = await fitFaults(part, { frames: RIG_FRAMES, controls: '.guitar-bar' });

          expect(faults.measured, `${selector} was not measured`).toBeGreaterThan(0);
          expect(faults.outside, `${selector}: words leave their box`).toEqual([]);
          expect(faults.controls, `${selector}: level bars leave their node`).toEqual([]);
        }
      });
    }

    for (const text of ['100%', '150%', '200%']) {
      for (const width of BAR_WIDTHS) {
        test(`${path} shows all level bars at ${width} with the text at ${text}`, async ({
          page,
        }) => {
          await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
          await gotoSettled(page, path);
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = size;
          }, text);
          const chain = page.locator('#sec-guitar .guitar-chain');
          await scrollToCenter(chain);

          const bars = await chain.locator('.guitar-node').evaluateAll((nodes) =>
            nodes.map((node) => {
              const style = getComputedStyle(node);
              const box = node.getBoundingClientRect();
              const right =
                box.right -
                Number.parseFloat(style.borderRightWidth) -
                Number.parseFloat(style.paddingRight);
              const rects = [...node.querySelectorAll('.guitar-bar')].map((bar) =>
                bar.getBoundingClientRect(),
              );
              return {
                total: rects.length,
                inside: rects.filter((bar) => bar.width > 1 && bar.right <= right + 1).length,
              };
            }),
          );

          expect(bars.length, 'the rig nodes were not found').toBeGreaterThan(0);
          for (const node of bars) {
            expect(node.inside, 'a level bar leaves its node').toBe(node.total);
          }
        });
      }
    }
  }
});
