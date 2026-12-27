import { WIDTH, waitForStableHref, waitForStablePosition } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SECTION = 'sec-projects';
const VIEWPORTS = [
  { name: 'phone', width: WIDTH.PHONE, height: 844 },
  { name: 'desktop', width: WIDTH.DESKTOP, height: 720 },
] as const;
const TOP_BAND_PX = 260;
const LOAD_SCROLL_TIMEOUT_MS = 20_000;
const SWITCH = '[data-lang-switch]:visible';

const target = (page: Page, locale: 'en' | 'pt') =>
  page.locator(`${SWITCH} a[hreflang="${locale}"]`).first();

for (const viewport of VIEWPORTS) {
  test.describe(`language switch keeps the section at ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('en to pt lands on the same section', async ({ page }) => {
      await gotoSettled(page, `/#${SECTION}`);
      await waitForStablePosition(page, `#${SECTION}`);
      await expect(target(page, 'pt')).toHaveAttribute('href', `/pt#${SECTION}`);
      await waitForStableHref(page, '[data-lang-switch] a[hreflang="pt"]');

      await target(page, 'pt').click();

      await expect(page).toHaveURL(new RegExp(`/pt#${SECTION}$`));
      await expect
        .poll(
          () => page.locator(`#${SECTION}`).evaluate((node) => node.getBoundingClientRect().top),
          {
            message: 'the section lands near the top of the viewport, not at the page top',
            timeout: LOAD_SCROLL_TIMEOUT_MS,
          },
        )
        .toBeLessThan(TOP_BAND_PX);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    });

    test('pt to en lands on the same section', async ({ page }) => {
      await gotoSettled(page, `/pt#${SECTION}`);
      await waitForStablePosition(page, `#${SECTION}`);
      await expect(target(page, 'en')).toHaveAttribute('href', `/#${SECTION}`);
      await waitForStableHref(page, '[data-lang-switch] a[hreflang="en"]');

      await target(page, 'en').click();

      await expect(page).toHaveURL(new RegExp(`/#${SECTION}$`));
      await expect
        .poll(() => page.evaluate(() => window.scrollY), { timeout: LOAD_SCROLL_TIMEOUT_MS })
        .toBeGreaterThan(0);
    });

    test('follows the section the reader scrolled to, not only the address', async ({ page }) => {
      await gotoSettled(page, '/');
      await scrollToCenter(page.locator(`#${SECTION}`));
      await page.evaluate(
        (id) =>
          window.scrollTo(
            0,
            (document.getElementById(id) as HTMLElement).getBoundingClientRect().top +
              window.scrollY -
              100,
          ),
        SECTION,
      );

      await expect(target(page, 'pt')).toHaveAttribute('href', `/pt#${SECTION}`);
    });

    test('at the top of the page the switch stays a plain page link', async ({ page }) => {
      await gotoSettled(page, '/');

      await expect(target(page, 'pt')).toHaveAttribute('href', '/pt');
    });
  });
}

test.describe('language switch without JavaScript', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: WIDTH.DESKTOP, height: 720 } });

  test('stays a working link to the other home page', async ({ page }) => {
    await page.goto(`/#${SECTION}`);
    await expect(target(page, 'pt')).toHaveAttribute('href', '/pt');

    await target(page, 'pt').click();

    await expect(page).toHaveURL(/\/pt$/);
  });
});

test.describe('language switch on pages that own their switch', () => {
  test('the CV switch is never given a section hash', async ({ page }) => {
    await page.goto('/cv');

    const links = page.locator('nav[aria-label="Language"] a[hreflang="pt"]');
    await expect(links.first()).toBeAttached();
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('href', '/pt/cv');
    }
  });
});
