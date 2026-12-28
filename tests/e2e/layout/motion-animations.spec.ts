import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { runningAnimations } from '@/tests/e2e/_helpers/motion';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const animationNames = async (page: Page) =>
  (await runningAnimations(page)).map((animation) => animation.name);

const reach = async (page: Page, selector: string) => {
  const target = page.locator(selector).first();
  await scrollToCenter(target);
  await expect(target).toBeVisible();
};

test.describe('decorative animations run while motion is on', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP, timezoneId: 'Europe/Berlin' });

  test('the guitar signal chart, the contact map route and the CRT beam animate with motion on', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('button[data-motion="on"]').first()).toBeVisible();
    await expect
      .poll(() => animationNames(page), {
        message: 'the CRT scan beam stopped: check body[data-motion] and the CRTOverlay.css rules',
      })
      .toContain('crt-scan-beam');

    await reach(page, '[data-testid="eq-spectrum"]');
    await expect
      .poll(() => animationNames(page), {
        message: 'the guitar signal chain bars stopped bouncing with motion on',
      })
      .toContain('eq-bounce');
    await expect.poll(() => animationNames(page)).toContain('guitar-scan-beam');

    await scrollToCenter(page.locator('#contact-timezone-title'));
    await reach(page, '.ctz-route');
    await expect
      .poll(() => animationNames(page), {
        message: 'the contact map route stopped marching with motion on',
      })
      .toContain('ctz-march');
  });

  test('turning motion off stops the same animations', async ({ page }) => {
    await page.goto('/');
    await reach(page, '[data-testid="eq-spectrum"]');
    await expect.poll(() => animationNames(page)).toContain('eq-bounce');
    await page.locator('button[data-motion="on"]').first().click();
    await expect(page.locator('button[data-motion="off"]').first()).toBeVisible();
    await expect.poll(() => animationNames(page)).not.toContain('eq-bounce');
    await expect.poll(() => animationNames(page)).not.toContain('crt-scan-beam');
  });
});
