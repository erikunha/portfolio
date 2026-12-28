import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import {
  DOCK_MENU,
  gotoHydrated,
  MOTION_TOPBAR_TOGGLE,
  openSectionMenu,
  waitForHydration,
} from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { askShell, SHELL_SELECTOR } from '@/tests/e2e/_helpers/shell';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { revealToTop } from '@/tests/e2e/_helpers/to-top';

const { section } = contactCopy[SITE_LOCALE.en];
const CONTACT_SECTION = '#sec-contact';

test.describe('main controls with motion off', () => {
  test.beforeEach(async ({ page }) => {
    await freezeMotion(page);
  });

  test.describe('on a desktop', () => {
    test.use({ viewport: VIEWPORTS.DESKTOP });

    test('section link, copy, terminal, language and MOTION all act', async ({
      page,
      context,
      browserName,
    }) => {
      if (browserName === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      }
      const body = page.locator('body');
      await gotoHydrated(page, '/', MOTION_TOPBAR_TOGGLE);
      await expect(body).toHaveAttribute('data-motion', 'reduce');

      await page.locator(`.desktop-topbar nav a[href$="${CONTACT_SECTION}"]`).click();
      await expect(page.locator(CONTACT_SECTION)).toBeInViewport();
      await expect(page).toHaveURL(new RegExp(`${CONTACT_SECTION}$`));

      const copy = page.locator('.contact-copy-btn');
      await waitForHydration(page, '.contact-copy-btn');
      await copy.click();
      await expect(copy).toHaveText(section.copyEmailCopied);

      await scrollToCenter(page.getByTestId('shell-form'));
      await waitForHydration(page, SHELL_SELECTOR.form);
      await askShell(page, 'help');
      await expect(page.locator(SHELL_SELECTOR.output).last()).toBeVisible();

      await page.locator(MOTION_TOPBAR_TOGGLE).click();
      await expect(body).not.toHaveAttribute('data-motion', 'reduce');
      await page.locator(MOTION_TOPBAR_TOGGLE).click();
      await expect(body).toHaveAttribute('data-motion', 'reduce');

      await page.locator('[data-lang-switch] a[href^="/pt"]:visible').click();
      await expect(page).toHaveURL(/\/pt(#[\w-]+)?$/);
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: VIEWPORTS.PHONE });

    test('the menu opens, closes, takes the visitor to a section and to top acts', async ({
      page,
    }) => {
      await gotoHydrated(page, '/', DOCK_MENU);
      const drawer = page.getByRole('dialog');

      await openSectionMenu(page);
      await expect(drawer).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);

      await openSectionMenu(page);
      await drawer
        .getByRole('link')
        .and(drawer.locator(`a[href$="${CONTACT_SECTION}"]`))
        .click();
      await expect(drawer).toHaveCount(0);
      await expect(page.locator(CONTACT_SECTION)).toBeInViewport();

      await revealToTop(page);
      await page.locator('.to-top-btn').click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });
  });
});
