import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const dot = (page: Page) => page.locator('button[data-motion] > span[aria-hidden="true"]').first();
const animationName = (page: Page) =>
  dot(page).evaluate((node) => getComputedStyle(node).animationName);

test.describe('status dots blink while motion is on', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

  test('the MOTION dot blinks with motion on and stops when motion is turned off', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('button[data-motion="on"]').first()).toBeVisible();
    expect(await animationName(page)).toBe('live-blink');
    await page.locator('button[data-motion="on"]').first().click();
    await expect(page.locator('button[data-motion="off"]').first()).toBeVisible();
    expect(await animationName(page)).toBe('none');
  });

  test('the MOTION dot is square like the menu dot', async ({ page }) => {
    await page.goto('/');
    await expect(dot(page)).toBeVisible();
    expect(
      await dot(page).evaluate((node) => getComputedStyle(node).borderTopLeftRadius),
      'status dots follow the sharp-corner rule; drop rounded-full or border-radius: 50%',
    ).toBe('0px');
  });

  test('the MOTION dot stays solid while MOTION is off', async ({ page }) => {
    await freezeMotion(page);
    await page.goto('/');
    await expect(dot(page)).toBeVisible();
    expect(await animationName(page)).toBe('none');
  });
});
