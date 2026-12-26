import { serverErrorCore } from '@/content/server-error-core';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import { auditScope } from '@/tests/e2e/_helpers/axe-profile';
import { horizontalOverflow, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { CRASH_SURFACE, type CrashSurface, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const HOME_PATHS: Record<SiteLocale, string> = { en: '/', pt: '/pt' };
const SURFACES: readonly CrashSurface[] = Object.values(CRASH_SURFACE);
const WIDTHS = [VIEWPORTS.PHONE_NARROW, VIEWPORTS.PHONE] as const;
const RECOVERED_MARKER = '[data-testid="hero-name"]';
const SHELL_CHROME = '.app-content';
const SETTLED_ROUTE_ERROR_BODY = '.err-log-boot';
const MIN_TARGET_PX = 44;
const ERROR_MAIN = 'main#main-content';

async function openCrashed(page: Page, surface: CrashSurface, path: string): Promise<void> {
  await installMockBackend(page, { log: 'accept' });
  await freezeMotion(page);
  await crashOnce(page, surface);
  await page.goto(path);
}

for (const surface of SURFACES) {
  for (const locale of Object.values(SITE_LOCALE)) {
    const core = serverErrorCore[locale];

    test.describe(`${surface} error boundary, ${locale}`, { tag: '@cross-browser' }, () => {
      test('names the failure, focuses the heading and offers both exits', async ({ page }) => {
        await openCrashed(page, surface, HOME_PATHS[locale]);

        const heading = page.getByRole('heading', { level: 1, name: core.code });
        await expect(heading).toBeVisible();
        await expect(heading).toBeFocused();
        await expect(page.getByRole('alert').filter({ hasText: core.message })).toBeVisible();
        await expect(page.getByRole('button', { name: core.retryLabel })).toBeVisible();
        await expect(page.getByRole('link', { name: core.home.label })).toHaveAttribute(
          'href',
          core.home.href,
        );
      });

      test('offers the site email, after retry and home, on a full-size target', async ({
        page,
      }) => {
        await openCrashed(page, surface, HOME_PATHS[locale]);
        await expect(page.getByRole('heading', { level: 1, name: core.code })).toBeVisible();
        const email = page.getByRole('main').getByRole('link', { name: EMAIL_ADDRESS });
        await expect(email).toHaveAttribute('href', `mailto:${EMAIL_ADDRESS}`);

        const follows = await email.evaluate((link) => {
          const actions = [...document.querySelectorAll('main .err-actions > *')];
          return actions.every(
            (action) => action.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
        });
        expect(follows, 'the email comes after retry and home in the tab order').toBe(true);

        const box = await email.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(MIN_TARGET_PX);
        expect(box?.height).toBeGreaterThanOrEqual(MIN_TARGET_PX);
      });

      test(`renders inside ${surface === CRASH_SURFACE.route ? 'the page shell' : 'its own document'} in ${SITE_HTML_LANG[locale]}`, async ({
        page,
      }) => {
        await openCrashed(page, surface, HOME_PATHS[locale]);
        await expect(page.getByRole('heading', { level: 1, name: core.code })).toBeVisible();

        expect(await page.evaluate(() => document.documentElement.lang)).toBe(
          SITE_HTML_LANG[locale],
        );
        await expect(page.locator(SHELL_CHROME)).toHaveCount(
          surface === CRASH_SURFACE.route ? 1 : 0,
        );
      });

      test('the retry button recovers the page', async ({ page }) => {
        await openCrashed(page, surface, HOME_PATHS[locale]);
        const settled =
          surface === CRASH_SURFACE.route
            ? page.locator(SETTLED_ROUTE_ERROR_BODY)
            : page.getByRole('button', { name: core.retryLabel });
        await expect(
          settled,
          'click retry only once the error screen is up, past any lazy fallback swap',
        ).toBeAttached();
        await page.getByRole('button', { name: core.retryLabel }).click();

        await expect(page.getByRole('heading', { level: 1, name: core.code })).toHaveCount(0);
        await expect(page.locator(RECOVERED_MARKER).first()).toBeAttached();
        await expect(page.getByRole('alert').filter({ hasText: core.message })).toHaveCount(0);
      });

      for (const viewport of WIDTHS) {
        test(`does not scroll sideways at ${viewport.width}px`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await openCrashed(page, surface, HOME_PATHS[locale]);
          await expect(page.getByRole('heading', { level: 1, name: core.code })).toBeVisible();

          expect(
            await horizontalOverflow(page),
            'the 500 panel must fit the narrowest phone without a sideways scroll',
          ).toEqual([]);

          if (surface === CRASH_SURFACE.route && viewport === VIEWPORTS.PHONE) {
            const audited = await auditScope(page, ERROR_MAIN);
            expect(audited.applicableRules).not.toEqual([]);
            expect(audited.violations).toEqual([]);
          }
        });
      }
    });
  }
}
