import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const MISSING_PAGE = '/this-page-does-not-exist';
const SHORT_PHONE = { width: WIDTH.PHONE_COMPACT, height: 667 } as const;
const CLOCK_STEP_MS = 100;
const UNTIL_THE_REFLECTION_IS_WHOLE_MS = 3000;

function inkAroundTheTitle(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.water-number__canvas') as HTMLCanvasElement;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    const view = canvas.getBoundingClientRect();
    const scale = canvas.width / view.width;
    const inked = (left: number, top: number, right: number, bottom: number) => {
      const { data } = context.getImageData(
        Math.round((left - view.left) * scale),
        Math.round((top - view.top) * scale),
        Math.round((right - left) * scale),
        Math.round((bottom - top) * scale),
      );
      return data.filter((value, index) => index % 4 === 3 && value > 0).length;
    };
    const [number] = [...document.querySelectorAll('.water-number pre > span')]
      .map((rows) => rows.getBoundingClientRect())
      .filter((box) => box.height > 0);
    const title = document.createRange();
    title.selectNodeContents(document.querySelector('main h1') as Element);
    const lines = [...title.getClientRects()];
    const [first] = lines;
    if (!number || !first) return null;
    return {
      reflected: inked(number.left, number.bottom, number.right, first.top),
      behindTheTitle: lines.reduce(
        (total, line) => total + inked(line.left, line.top, line.right, line.bottom),
        0,
      ),
    };
  });
}

async function drawTheWholeReflection(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      await page.clock.runFor(CLOCK_STEP_MS);
      return page.locator('.water-number').getAttribute('data-drawing');
    })
    .toBe('');
  await page.clock.runFor(UNTIL_THE_REFLECTION_IS_WHOLE_MS);
}

for (const viewport of [SHORT_PHONE, VIEWPORTS.PHONE_NARROW]) {
  test.describe(`the reflection of the number at ${viewport.width}x${viewport.height} @cross-browser`, () => {
    test.use({ viewport });

    test('ends above the title', async ({ page }) => {
      await page.clock.install();
      await page.goto(MISSING_PAGE);
      await drawTheWholeReflection(page);

      const ink = await inkAroundTheTitle(page);

      expect(ink?.reflected, 'the reflection is drawn under the number').toBeGreaterThan(0);
      expect(ink?.behindTheTitle, 'ink of the reflection behind the title').toBe(0);
    });
  });
}
