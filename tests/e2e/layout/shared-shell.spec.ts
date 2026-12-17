import { brandByLocale } from '@/content/brand';
import { LINKS_PATH } from '@/content/links.constants';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import {
  boxOf,
  horizontalOverflow,
  PHONE_PAIR_WIDTHS,
  VIEWPORTS,
  WIDTH,
} from '@/tests/e2e/_helpers/geometry';
import { gotoHydrated, MENU_TRIGGER, openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SHELL_PATHS: readonly { path: string; locale: SiteLocale }[] = [
  { path: '/', locale: SITE_LOCALE.en },
  { path: '/design-system', locale: SITE_LOCALE.en },
  { path: '/design-system/tokens', locale: SITE_LOCALE.en },
  { path: LINKS_PATH.pt, locale: SITE_LOCALE.pt },
  { path: LINKS_PATH.en, locale: SITE_LOCALE.en },
];
const OVERFLOW_PATHS = [
  '/',
  '/design-system',
  '/design-system/tokens',
  '/design-system/components',
  '/links',
  '/links/en',
];
const { DESKTOP, PHONE } = VIEWPORTS;
const WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.DESKTOP,
  WIDTH.DESKTOP_LARGE,
];
const PHONE_MAX_WIDTH = WIDTH.BELOW_TABLET;
const DRAWER = '#section-drawer';
const DS_DRAWER_NAV = 'Design system menu';

test.describe('one shell on every page', () => {
  for (const { path, locale } of SHELL_PATHS) {
    const chrome = siteNavChrome(locale);
    const menuName = chrome.navigation.copy.openMenu;
    const homeName = brandByLocale[locale].accessibleName;
    test(`${path} carries the home topbar at desktop`, async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await gotoSettled(page, path);
      const topbar = page.locator('.desktop-topbar');
      await expect(topbar).toBeVisible();
      const homeLink = topbar.getByRole('link', { name: homeName });
      await expect(homeLink).toBeVisible();
      await expect(topbar.locator('.window-chrome, [class*="window-chrome"]')).toHaveCount(0);
      const menu = topbar.getByRole('button', { name: menuName });
      await expect(menu).toBeVisible();
      const [iconBox, menuBox] = await Promise.all([
        boxOf(homeLink, 'the brand icon'),
        boxOf(menu, 'the menu trigger'),
      ]);
      expect(
        iconBox.x,
        'the brand icon sits right of the menu trigger, at the far end of the bar',
      ).toBeGreaterThan(menuBox.x);
      await expect(
        topbar.getByRole('link', { name: chrome.topbarHire.accessibleName }),
      ).toBeVisible();
      await expect(page.locator('.site-bar')).toHaveCount(0);
    });

    test(`${path} carries the mobile title bar and the dock on a phone`, async ({ page }) => {
      await page.setViewportSize(PHONE);
      await gotoSettled(page, path);
      const bar = page.locator('.mobile-title-bar');
      await expect(bar).toBeVisible();
      await expect(bar.getByRole('link', { name: homeName })).toBeVisible();
      await expect(bar.getByRole('button', { name: menuName })).toBeVisible();
      await expect(
        page.getByRole('navigation', { name: chrome.navigation.copy.dockLabel }),
      ).toBeVisible();
      await expect(page.locator('main#main-content')).toHaveCount(1);
    });
  }

  test('a real click on the menu trigger opens the one drawer that links the other pages', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await gotoHydrated(page, LINKS_PATH.en, MENU_TRIGGER);
    await openSectionMenu(page);
    const drawer = page.locator(DRAWER);
    await expect(drawer).toHaveClass(/is-open/);
    for (const name of ['CV', 'DESIGN_SYSTEM', 'LINKS']) {
      await expect(drawer.getByRole('link', { name: new RegExp(name) })).toBeVisible();
    }
  });

  test('the design-system drawer also lists the design-system pages', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await gotoHydrated(page, '/design-system/tokens', MENU_TRIGGER);
    await openSectionMenu(page);
    const drawer = page.locator(DRAWER);
    await expect(drawer).toHaveClass(/is-open/);
    const pages = drawer.getByRole('navigation', { name: DS_DRAWER_NAV });
    await expect(pages.getByRole('link', { name: 'COMPONENTS' })).toBeVisible();
    await expect(pages.getByRole('link', { name: 'TOKENS' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('no dock item claims the home section off the home page', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await gotoSettled(page, '/links');
    await expect(
      page.getByRole('navigation', { name: 'primary' }).locator('[aria-current]'),
    ).toHaveCount(0);
  });

  for (const width of [WIDTH.PHONE, WIDTH.TABLET]) {
    test(`the design-system side rail is not repeated at the end of a ${width}px page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: PHONE.height });
      await gotoSettled(page, '/design-system');
      await expect(page.locator('.ds-sidebar:visible')).toHaveCount(0);
    });
  }

  test('the design-system side rail shows from 1024px', async ({ page }) => {
    await page.setViewportSize({ width: WIDTH.LAPTOP, height: DESKTOP.height });
    await gotoSettled(page, '/design-system');
    await expect(page.locator('.ds-sidebar:visible')).toHaveCount(1);
  });

  for (const width of WIDTHS) {
    for (const path of OVERFLOW_PATHS) {
      test(`${path} has no sideways scroll at ${width}`, async ({ page }) => {
        await page.setViewportSize({
          width,
          height: width <= PHONE_MAX_WIDTH ? PHONE.height : DESKTOP.height,
        });
        await gotoSettled(page, path);
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      });
    }
  }
});

for (const path of ['/', '/pt']) {
  for (const width of PHONE_PAIR_WIDTHS) {
    test(`${path} centers the EN/PT switch in the mobile title bar at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoSettled(page, path);
      const bar = page.locator('.mobile-title-bar');
      const toggle = bar.locator('[data-lang-switch]');
      await expect(toggle).toBeVisible();
      const [barBox, switchBox] = await Promise.all([bar.boundingBox(), toggle.boundingBox()]);
      if (!barBox || !switchBox) throw new Error('the bar and the switch must both render a box');
      const barCenter = barBox.x + barBox.width / 2;
      const switchCenter = switchBox.x + switchBox.width / 2;
      expect(Math.abs(switchCenter - barCenter)).toBeLessThanOrEqual(1);
    });
  }
}
