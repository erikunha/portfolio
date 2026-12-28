import { footerContent } from '@/content/footer';
import { SITE_LOCALE } from '@/content/site-locale';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const TOUCH_CONTEXT = { viewport: VIEWPORTS.PHONE, hasTouch: true, isMobile: true };
const KEYBOARD_CONTEXT = {
  viewport: VIEWPORTS.DESKTOP,
  hasTouch: false,
  isMobile: false,
};
const TOUCH_TARGET_PX = 44;
const LOCALES = [
  { path: '/', locale: SITE_LOCALE.en },
  { path: '/pt', locale: SITE_LOCALE.pt },
] as const;

for (const { path, locale } of LOCALES) {
  const { touch, key } = footerContent[locale].reboot;

  test(`${locale}: a touch screen shows the tap wording, not the key hint`, async ({ browser }) => {
    await withContext(browser, TOUCH_CONTEXT, async (context) => {
      const page = await context.newPage();
      await freezeMotion(page);
      await gotoSettled(page, path);
      const link = page.locator('footer .footer-reboot');
      await scrollToCenter(link);
      expect(
        await link.evaluate((node) => getComputedStyle(node, '::before').content),
        'the tap wording comes from the data-touch-label attribute',
      ).toBe(`"${touch}"`);
      await expect(link.locator('.footer-reboot-keys')).toBeHidden();
      const box = await link.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      expect(box?.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    });
  });

  test(`${locale}: a keyboard device shows the key hint, not the tap wording`, async ({
    browser,
  }) => {
    await withContext(browser, KEYBOARD_CONTEXT, async (context) => {
      const page = await context.newPage();
      await freezeMotion(page);
      await gotoSettled(page, path);
      const link = page.locator('footer .footer-reboot');
      await scrollToCenter(link);
      expect(await link.evaluate((node) => getComputedStyle(node, '::before').content)).toBe(
        'none',
      );
      await expect(link.locator('.footer-reboot-keys kbd')).toHaveText(key);
    });
  });
}
