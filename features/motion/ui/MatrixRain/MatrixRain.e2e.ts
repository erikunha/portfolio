import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import {
  gotoHydrated,
  MENU_TRIGGER,
  openSectionMenu,
  waitForHydration,
} from '@/tests/e2e/_helpers/hydration';
import { menuSettled } from '@/tests/e2e/_helpers/menu-pictures';
import { freezeMotion, MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/tests/e2e/_helpers/motion';
import { countChangedCanvasSamplesInWindow } from '@/tests/e2e/_helpers/observe-window';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const RAIN_CANVAS = 'canvas[style*="position: fixed"]';
const TOGGLE = '.topbar-action-toggle';
const STILL_OBSERVATION_WINDOW_MS = 700;
const STILL_SAMPLE_MS = 100;
const RAIN_START_TIMEOUT_MS = 8000;
const CANVAS_DEFAULT_WIDTH = 300;
const CRT_LAYERS = ['crt-noise', 'crt-flicker', 'crt-scan-beam'];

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

function crtTimes(page: Page): Promise<number[]> {
  return page.evaluate(
    (layers) =>
      layers.flatMap((id) => {
        const time = document
          .querySelector(`[data-testid="${id}"]`)
          ?.getAnimations()[0]?.currentTime;
        return typeof time === 'number' ? [time] : [];
      }),
    CRT_LAYERS,
  );
}

async function waitForBackgroundMotion(page: Page): Promise<void> {
  await waitForRainPainted(page);
  const frame = await snapshot(page);
  await expect
    .poll(() => crtTimes(page), { timeout: RAIN_START_TIMEOUT_MS })
    .toHaveLength(CRT_LAYERS.length);
  const times = await crtTimes(page);
  await expect
    .poll(
      async () => {
        const current = await crtTimes(page);
        return (
          current.length === CRT_LAYERS.length &&
          current.every((time, index) => time > (times[index] ?? Infinity)) &&
          (await snapshot(page)) !== frame
        );
      },
      { timeout: RAIN_START_TIMEOUT_MS, message: 'the rain and every CRT layer must advance' },
    )
    .toBe(true);
  await waitForRainPainted(page);
}

test.describe('Matrix rain and CRT layers behind the section menu', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

  test('the section menu pauses the rain and CRT layers until it closes', async ({ page }) => {
    await gotoHydrated(page, '/', TOGGLE);
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(RAIN_CANVAS)).toBeVisible();
    await waitForBackgroundMotion(page);

    await openSectionMenu(page);
    const menu = page.getByRole('dialog', { name: 'Section menu' });
    await expect(menu).toBeVisible();
    await menuSettled(page);
    const frame = await snapshot(page);
    const times = await crtTimes(page);
    expect(times).toHaveLength(CRT_LAYERS.length);
    expect(await countChangedRainSamples(page, frame), 'rain behind the menu').toBe(0);
    expect(await crtTimes(page), 'CRT clocks behind the menu').toEqual(times);
    await expect(menu).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'true');
    await waitForBackgroundMotion(page);
  });

  test('keyboard menu navigation keeps MOTION off and returns focus', async ({
    page,
    browserName,
  }) => {
    await freezeMotion(page);
    await gotoHydrated(page, '/', [TOGGLE, MENU_TRIGGER]);
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'false');
    await waitForRainPainted(page);
    const still = await snapshot(page);
    const opener = page.getByRole('button', { name: 'Open menu', exact: true });
    const menu = page.getByRole('dialog', { name: 'Section menu' });

    const expectMotionOff = async () => {
      expect(await countChangedRainSamples(page, still)).toBe(0);
      for (const id of CRT_LAYERS) {
        await expect(page.getByTestId(id)).toHaveCSS('animation-name', 'none');
      }
      expect(await page.evaluate((key) => localStorage.getItem(key), MOTION_STORAGE_KEY)).toBe(
        MOTION_CHOICE.off,
      );
    };

    await page.keyboard.press(tabKey(browserName));
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press(tabKey(browserName));
    await expect(opener).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'MOTION' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expectMotionOff();

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'false');
    await expectMotionOff();
  });
});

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
