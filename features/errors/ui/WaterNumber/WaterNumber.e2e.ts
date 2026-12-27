import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import {
  countChangedCanvasSamplesInWindow,
  countLitCanvasSamplesInWindow,
} from '@/tests/e2e/_helpers/observe-window';
import { expect, type Locator, test } from '@/tests/e2e/_helpers/test';

const MISSING_PAGE = '/this-page-does-not-exist';
const PAGE_RAIN = 'canvas[style*="position: fixed"]';
const WATER = '.water-number__canvas';
const RAIN_WOULD_HAVE_STARTED_MS = 3000;
const SAMPLE_MS = 250;

async function countChanges(canvas: Locator): Promise<number> {
  const still = await canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL());
  return countChangedCanvasSamplesInWindow(canvas, still, RAIN_WOULD_HAVE_STARTED_MS, SAMPLE_MS);
}

test.describe('the water scene of the 404 @cross-browser', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

  test('draws on its own canvas while the page rain stays dark', async ({ page }) => {
    await page.goto(MISSING_PAGE);
    await expect(page.locator('.water-number')).toHaveAttribute('data-drawing', '');
    await expect(page.locator(WATER)).toBeInViewport();

    const [water, rain] = await Promise.all([
      countChanges(page.locator(WATER)),
      countLitCanvasSamplesInWindow(page.locator(PAGE_RAIN), RAIN_WOULD_HAVE_STARTED_MS, SAMPLE_MS),
    ]);

    expect(water).toBeGreaterThan(0);
    expect(rain).toBe(0);
  });
});
