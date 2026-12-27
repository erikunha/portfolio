import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { fitFaults } from '@/tests/e2e/_helpers/text-fit';

const VIEWPORT_HEIGHT = 900;
const TEXT_SIZES = ['150%', '200%'] as const;
const WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE_COMPACT, WIDTH.PHONE, WIDTH.PHONE_ANDROID_LARGE];
const MIXERS = [
  {
    name: 'phone',
    testId: 'daw-mixer-mobile',
    touch: true,
    frames: '[data-testid^="channel-mobile-"], [data-testid^="plugin-mobile-"]',
    controls: '.mx-dial, .mx-static-meter, .mx-fader, .mx-toggle-on, .mx-toggle-off',
  },
  {
    name: 'narrow window',
    testId: 'daw-mixer-desktop',
    touch: false,
    frames: '.daw-channel-row, .plugin-chip, [data-testid="session-header"]',
    controls: 'button, [role="slider"], .mx-dial',
  },
] as const;

for (const mixer of MIXERS) {
  test.describe(`the ${mixer.name} mixer with large text @cross-browser`, () => {
    test.use({ hasTouch: mixer.touch, isMobile: mixer.touch });

    for (const path of ['/', '/pt']) {
      for (const text of TEXT_SIZES) {
        for (const width of WIDTHS) {
          test(`${path} keeps every word and control in its box at ${width} with the text at ${text}`, async ({
            page,
          }) => {
            await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
            await gotoSettled(page, path);
            await page.evaluate((size) => {
              document.documentElement.style.fontSize = size;
            }, text);
            const root = page.getByTestId(mixer.testId);
            await root.scrollIntoViewIfNeeded();

            const faults = await fitFaults(root, mixer);

            expect(faults.measured, 'the mixer words were not measured').toBeGreaterThan(0);
            expect(faults.outside, 'these words leave their box or are cut off').toEqual([]);
            expect(faults.split, 'these words fit on a line but run over two').toEqual([]);
            expect(faults.controls, 'these controls leave their box').toEqual([]);
          });
        }
      }
    }
  });
}
