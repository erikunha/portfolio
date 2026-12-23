import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { countChangedCanvasSamplesInWindow } from '@/tests/e2e/_helpers/observe-window';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const RAIN_CANVAS = 'canvas[style*="position: fixed"]';
const TOGGLE = '.topbar-action-toggle';
const STILL_OBSERVATION_WINDOW_MS = 700;
const STILL_SAMPLE_MS = 100;
const RAIN_START_TIMEOUT_MS = 8000;
const CANVAS_DEFAULT_WIDTH = 300;

async function snapshot(page: Page): Promise<string> {
  return page.locator(RAIN_CANVAS).evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
}

function countChangedRainSamples(page: Page, still: string): Promise<number> {
  return countChangedCanvasSamplesInWindow(
    page.locator(RAIN_CANVAS),
    still,
    STILL_OBSERVATION_WINDOW_MS,
    STILL_SAMPLE_MS,
  );
}

async function waitForRainPainted(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.locator(RAIN_CANVAS).evaluate((element, defaultWidth) => {
          const canvas = element as HTMLCanvasElement;
          if (canvas.width === defaultWidth) return false;
          const blank = document.createElement('canvas');
          blank.width = canvas.width;
          blank.height = canvas.height;
          return canvas.toDataURL() !== blank.toDataURL();
        }, CANVAS_DEFAULT_WIDTH),
      {
        timeout: RAIN_START_TIMEOUT_MS,
        message: 'the rain sizes its canvas and the first frame reaches the visible canvas',
      },
    )
    .toBe(true);
}

test.describe('Matrix rain follows the MOTION control', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

  test('starts when MOTION is switched on after loading with reduced motion', async ({ page }) => {
    await freezeMotion(page);
    await page.goto('/');
    await waitForHydration(page, TOGGLE);
    await expect(page.locator(RAIN_CANVAS)).toBeAttached();
    await waitForRainPainted(page);
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'false');

    const still = await snapshot(page);
    expect(
      await countChangedRainSamples(page, still),
      'the rain is still while motion is off',
    ).toBe(0);

    await page.locator(TOGGLE).click();
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => (await snapshot(page)) !== still, {
        timeout: RAIN_START_TIMEOUT_MS,
        message: 'the rain must start falling once motion is switched on',
      })
      .toBe(true);
  });

  test('stays still through a tab return while motion is off', async ({ page }) => {
    await freezeMotion(page);
    await page.goto('/');
    await waitForHydration(page, TOGGLE);
    await expect(page.locator(RAIN_CANVAS)).toBeAttached();
    await waitForRainPainted(page);

    const still = await snapshot(page);
    await page.evaluate(() => {
      for (const hidden of [true, false]) {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });

    expect(
      await countChangedRainSamples(page, still),
      'a tab return must not restart the rain with motion off',
    ).toBe(0);
  });
});
