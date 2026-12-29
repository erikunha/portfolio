import { openStill, skyline } from '@/tests/e2e/_helpers/city-view';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { expect, type Locator, type Page, test } from '@/tests/e2e/_helpers/test';

const WIDE = 110;
const CLOSE = 40;
const STEPS = 10;

async function pinch(page: Page, stage: Locator, from: number, to: number) {
  const { x, y } = await stage.locator('canvas').evaluate((canvas, offset) => {
    const box = canvas.getBoundingClientRect();
    const x = box.left + box.width / 2;
    for (const row of [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65]) {
      const y = box.top + box.height * row;
      if (
        document.elementFromPoint(x - offset, y) === canvas &&
        document.elementFromPoint(x + offset, y) === canvas
      )
        return { x, y };
    }
    throw new Error('Both fingers need a clear spot on the city');
  }, from);
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove', offset: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [
        { id: 1, x: x - offset, y },
        { id: 2, x: x + offset, y },
      ],
    });
  await touch('touchStart', from);
  for (let step = 1; step <= STEPS; step++)
    await touch('touchMove', from + ((to - from) * step) / STEPS);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

test('pinching shrinks the city and spreading two fingers enlarges it at the same page scale', async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'Two fingers require mobile Chromium CDP');
  const stage = await openStill(page, VIEWPORTS.PHONE);
  const scale = () => page.evaluate(() => window.visualViewport?.scale);
  const opening = await skyline(page, stage);
  const pageScale = await scale();
  expect(pageScale).toBeGreaterThan(0);

  await pinch(page, stage, WIDE, CLOSE);
  const smaller = await skyline(page, stage);
  expect(smaller.span).toBeLessThan(opening.span);
  expect(await scale()).toBe(pageScale);

  await pinch(page, stage, CLOSE, WIDE);
  expect((await skyline(page, stage)).span).toBeGreaterThan(smaller.span);
  expect(await scale()).toBe(pageScale);
});
