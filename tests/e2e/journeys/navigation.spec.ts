import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, gotoHydrated, openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { menuSettled } from '@/tests/e2e/_helpers/menu-pictures';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SECTION_COUNT = 9;
const MENU_MARGIN_X = 4;

test.describe('navigation: drawer at 390px', () => {
  test.use({ viewport: VIEWPORTS.PHONE });

  test('the drawer is closed, opens from Menu and lists the nine destinations', async ({
    page,
  }) => {
    await gotoHydrated(page, '/', DOCK_MENU);
    await expect(page.locator('#section-drawer')).toBeHidden();
    await page
      .getByRole('navigation', { name: 'primary' })
      .getByRole('button', { name: /^MENU/ })
      .click();
    const drawer = page.getByRole('dialog', { name: 'Section menu' });
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole('navigation', { name: 'Page sections' }).getByRole('link'),
    ).toHaveCount(SECTION_COUNT);
    await expect(
      drawer.getByRole('link', { name: 'Home' }),
      'the drawer opens focused on the current section, not on the close button',
    ).toBeFocused();
  });

  test('choosing a destination closes the drawer and lands on the section', async ({ page }) => {
    await gotoHydrated(page, '/', DOCK_MENU);
    await page
      .getByRole('navigation', { name: 'primary' })
      .getByRole('button', { name: /^MENU/ })
      .click();
    await page.getByRole('dialog').getByRole('link', { name: 'Contact' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('#sec-contact')).toBeInViewport();
  });

  test('the menu covers the screen and stays open when its empty margin is clicked', async ({
    page,
  }) => {
    await gotoHydrated(page, '/', DOCK_MENU);
    await openSectionMenu(page);
    await menuSettled(page);
    const menu = page.getByRole('dialog', { name: 'Section menu' });
    const { height } = page.viewportSize() ?? { height: 0 };
    expect(await menu.boundingBox()).toMatchObject({ x: 0, y: 0, height });

    await page.mouse.click(MENU_MARGIN_X, height / 2);

    await expect(menu).toHaveAttribute('open', '');
    await expect(menu).not.toHaveAttribute('data-exiting');
  });

  test('the side position line is one decorative element hidden from assistive technology', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.pos-meter')).toHaveCount(1);
    await expect(page.locator('.pos-meter')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('progressbar', { includeHidden: true })).toHaveCount(0);
  });
});

test.describe('navigation: menu trigger at 1280px', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

  test('the position line follows the scroll', async ({ page }) => {
    await page.goto('/');
    const bar = page.locator('.pos-line');
    await expect(bar).toHaveCSS('--posf', '0');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).toHaveCSS('--posf', '1');
  });

  test('the menu trigger is the icon alone and no rail reserves width', async ({ page }) => {
    await page.goto('/');
    const trigger = page.locator('.desktop-topbar .menu-trigger');
    await expect(trigger).toHaveText('');
    await expect(trigger).toHaveAccessibleName('Open menu');
    const mainLeft = await page
      .locator('#main-content')
      .evaluate((el) => el.getBoundingClientRect().left);
    const topbarLeft = await page
      .locator('.desktop-topbar > div')
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(
      mainLeft,
      'the section rail is gone: the main content must not be offset by its width',
    ).toBe(topbarLeft);
  });
});

test.describe('navigation: wide desktop at 1600px', () => {
  test.use({ viewport: { width: WIDTH.DESKTOP_XL, height: 900 } });

  test('the drawer stays closed and the main content is not offset by a rail', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#section-drawer')).toBeHidden();
    const mainLeft = await page
      .locator('#main-content')
      .evaluate((el) => el.getBoundingClientRect().left);
    const topbarLeft = await page
      .locator('.desktop-topbar > div')
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(mainLeft).toBe(topbarLeft);
  });
});
