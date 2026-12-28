import { SECTION_REGISTRY } from '@/content/section-registry';
import { MENU_TRIGGER, openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { stubMenuPictures } from '@/tests/e2e/_helpers/menu-pictures';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const DRAWER = '#section-drawer';
const SHOWN = `${DRAWER} .wm-shot[data-on]`;
const OPENER = `${MENU_TRIGGER}:visible`;

const name = (page: Page, id: string) => page.locator(`${DRAWER} .wm-item[data-sec="${id}"]`);

async function openMenu(page: Page, path = '/') {
  const asked = await stubMenuPictures(page);
  await gotoSettled(page, path);
  return asked;
}

test('pictures are asked for only when the menu opens, then for the shown window', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const asked = await openMenu(page);
  expect(asked).toEqual([]);

  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'bio');
  await expect
    .poll(() => asked.find((address) => address.includes('/window/')))
    .toContain('/bio.img');
});

test('the window follows the focused name and keeps it', { tag: '@cross-browser' }, async ({
  page,
}) => {
  await openMenu(page);
  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveCount(1);

  await name(page, 'sec-git-log').focus();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-git-log');
  await page.locator(`${DRAWER} .menu-close`).focus();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-git-log');
});

test('the window follows the pointer', { tag: '@cross-browser' }, async ({ page, isMobile }) => {
  test.skip(isMobile, 'a touch screen has no hovering pointer');
  await openMenu(page);
  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveCount(1);

  await name(page, 'sec-projects').hover();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-projects');
});

test('every section has a name, in page order, and a choice goes there', {
  tag: '@cross-browser',
}, async ({ page }) => {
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

test('Escape closes the menu and returns focus to the opener', { tag: '@cross-browser' }, async ({
  page,
}) => {
  await openMenu(page);
  await openSectionMenu(page);
  await page.keyboard.press('Escape');
  await expect(page.locator(DRAWER)).toBeHidden();
  await expect(page.locator(OPENER).first()).toBeFocused();
});

test('with MOTION off nothing in the menu animates', { tag: '@cross-browser' }, async ({
  page,
}) => {
  await openMenu(page);
  await openSectionMenu(page);
  await page.locator(`${DRAWER} [data-motion-toggle]`).click();
  await name(page, 'sec-projects').focus();
  await expect(page.locator(SHOWN)).toHaveAttribute('data-sec', 'sec-projects');

  expect(
    await page.locator(DRAWER).evaluate((menu) => menu.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

test('the open menu is a modal dialog', { tag: '@cross-browser' }, async ({ page }) => {
  await openMenu(page);
  await openSectionMenu(page);
  expect(await page.locator(DRAWER).evaluate((menu) => menu.matches(':modal'))).toBe(true);
});

test('Escape twice in a row leaves the menu closed and the page unlocked', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await openMenu(page);
  await openSectionMenu(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator(DRAWER)).toBeHidden();
  await page.keyboard.press('PageDown');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('a menu reopened while it is leaving stays open', { tag: '@cross-browser' }, async ({
  page,
}) => {
  await openMenu(page);
  await openSectionMenu(page);
  await expect(page.locator(SHOWN)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.locator(OPENER).first().click();
  await expect
    .poll(() =>
      page.locator(DRAWER).evaluate((menu) => menu.getAnimations({ subtree: false }).length),
    )
    .toBe(0);
  await expect
    .poll(() =>
      page
        .locator(`${DRAWER} .wm-view`)
        .evaluate(
          (view) => view.getAnimations().filter((one) => one.playState === 'running').length,
        ),
    )
    .toBe(0);
  expect(await page.locator(DRAWER).evaluate((menu) => menu.matches(':modal'))).toBe(true);
});
