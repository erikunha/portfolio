import { serverErrorCore } from '@/content/server-error-core';
import { serverErrorContent } from '@/content/server-error-detail';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { CRASH_SURFACE, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HOME_PATHS: Record<SiteLocale, string> = { en: '/', pt: '/pt' };
const HOME_TITLE = /^Erik Cunha · /;
const DEVICE_WIDTH_VIEWPORT = 'width=device-width, initial-scale=1';
const VIEWPORT_META = 'meta[name="viewport"]';

for (const locale of Object.values(SITE_LOCALE)) {
  const core = serverErrorCore[locale];

  test.describe(`crashed document, ${locale}`, { tag: '@cross-browser' }, () => {
    test('the last-resort page keeps one title and one viewport through a retry', async ({
      page,
    }) => {
      await installMockBackend(page, { log: 'accept' });
      await crashOnce(page, CRASH_SURFACE.global);
      await page.goto(HOME_PATHS[locale]);
      await expect(page.getByRole('heading', { level: 1, name: core.code })).toBeVisible();

      await expect(page).toHaveTitle(core.metaTitle);
      await expect(page.locator(VIEWPORT_META)).toHaveCount(1);
      await expect(page.locator(VIEWPORT_META)).toHaveAttribute('content', DEVICE_WIDTH_VIEWPORT);

      await page.getByRole('button', { name: core.retryLabel }).click();

      await expect(page.locator('[data-testid="hero-name"]:visible')).toBeVisible();
      await expect(page.locator(VIEWPORT_META)).toHaveCount(1);
      await expect(page).toHaveTitle(HOME_TITLE);
    });

    test('the route error page does not claim a report it cannot confirm', async ({ page }) => {
      await installMockBackend(page, { log: 'accept' });
      await page.route('**/api/log', (route) => route.abort('failed'));
      await crashOnce(page, CRASH_SURFACE.route);
      await page.goto(HOME_PATHS[locale]);

      await expect(page.getByText(serverErrorContent[locale].bootReport)).toBeVisible();
    });
  });
}
