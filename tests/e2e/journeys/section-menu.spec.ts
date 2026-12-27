import { SECTION_REGISTRY } from '@/content/section-registry';
import { MENU_TRIGGER, openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const DRAWER = '#section-drawer';
const SHOWN = `${DRAWER} .wm-shot[data-on]`;
const OPENER = `${MENU_TRIGGER}:visible`;
const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><rect width="1280" height="800" fill="#00ff41"/></svg>';

const name = (page: Page, id: string) => page.locator(`${DRAWER} .wm-item[data-sec="${id}"]`);

async function openMenu(page: Page, path = '/') {
  const asked: string[] = [];
  await page.route('**/menu-shots/**', (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
  });
  await gotoSettled(page, path);
  return asked;
}

test('pictures are asked for only when the menu opens, then for the shown window', async ({
  page,
}) => {
  const asked = await openMenu(page);
  expect(asked).toEqual([]);

  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'bio');
  await expect.poll(() => asked.filter((address) => address.includes('/window/'))).toHaveLength(1);
});

test('the window follows the focused name and keeps it', async ({ page }) => {
  await openMenu(page);
  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveCount(1);

  await name(page, 'sec-git-log').focus();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-git-log');
  await page.locator(`${DRAWER} .menu-close`).focus();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-git-log');
});

test('the window follows the pointer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a touch screen has no hovering pointer');
  await openMenu(page);
  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveCount(1);

  await name(page, 'sec-projects').hover();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-projects');
});

test('every section has a name, in page order, and a choice goes there', async ({ page }) => {
  await openMenu(page);
  await openSectionMenu(page);
  await expect(page.locator(`${DRAWER} .wm-item`)).toHaveCount(SECTION_REGISTRY.length);
  expect(
    await page
      .locator(`${DRAWER} .wm-item`)
      .evaluateAll((links) => links.map((link) => link.getAttribute('data-sec'))),
  ).toEqual(SECTION_REGISTRY.map(({ id }) => id));

  await name(page, 'sec-guitar').click();
  await expect(page.locator(DRAWER)).toBeHidden();
  await expect(page).toHaveURL(/#sec-guitar$/);
  await expect(page.locator('#sec-guitar')).toBeFocused();
});

test('Escape closes the menu and returns focus to the opener', async ({ page }) => {
  await openMenu(page);
  await openSectionMenu(page);
  await page.keyboard.press('Escape');
  await expect(page.locator(DRAWER)).toBeHidden();
  await expect(page.locator(OPENER).first()).toBeFocused();
});

test('with MOTION off nothing in the menu animates', async ({ page }) => {
  await openMenu(page);
  await openSectionMenu(page);
  await page.locator(`${DRAWER} [data-motion-toggle]`).click();
  await name(page, 'sec-projects').focus();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-projects');

  expect(
    await page.locator(DRAWER).evaluate((menu) => menu.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the menu opens, its links work and no empty window is drawn', async ({ page }) => {
    await page.goto('/pt');
    await page.locator(OPENER).first().click();
    await expect(page.locator(`${DRAWER} .wm-item`)).toHaveCount(SECTION_REGISTRY.length);
    await expect(page.locator(`${DRAWER} .wm-view`)).toBeHidden();
    await expect(page.locator(`${DRAWER} [aria-current="location"]`)).toHaveCount(0);
    await page.getByRole('link', { name: 'Ver CV' }).click();
    await expect(page).toHaveURL(/\/pt\/cv$/);
  });
});
