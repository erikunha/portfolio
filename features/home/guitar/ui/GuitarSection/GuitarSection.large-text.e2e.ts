import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const VIEWPORT_HEIGHT = 900;
const WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.PHONE_ANDROID_LARGE];

for (const path of ['/', '/pt']) {
  for (const width of WIDTHS) {
    test(`${path} keeps the rig readable at ${width} with the text at 200%`, async ({ page }) => {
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
        return { found, ticks: ticks.length };
      });

      expect(faults.ticks, 'the axis labels were not measured').toBeGreaterThan(1);
      expect(faults.found).toEqual([]);
    });
  }
}
