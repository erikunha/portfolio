import { heightOf, settleFrames, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  expect,
  type Page,
  test,
} from '@/tests/e2e/_helpers/test';

const { PHONE, TABLET, DESKTOP } = VIEWPORTS;
const SUBPIXEL_PX = 1;
const SCROLL_MARGIN_PX = 100;
const PENDING_DATA = '#sec-live-metrics [aria-busy="true"]';
const ASK_REPLY = 'Short answer.';
const SHELL_INPUT = '[aria-label="shell command"]';
const SHELL_LOADING = '[data-testid="shell-line-loading"]';
const LOCALES = [
  { name: 'en', path: '/', locale: 'en-US', timezoneId: 'Europe/Berlin' },
  { name: 'pt', path: '/pt', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
] as const;
const FIXED_NOW = new Date('2026-11-02T15:00:00Z');
const TIMEZONE_PANEL_VIEWPORTS = [
  VIEWPORTS.PHONE_NARROW,
  PHONE,
  TABLET,
  { width: WIDTH.LAPTOP_WIDE, height: DESKTOP.height },
  DESKTOP,
] as const;

function inContext<T>(
  browser: Browser,
  baseURL: string | undefined,
  options: BrowserContextOptions,
  use: (context: BrowserContext) => Promise<T>,
): Promise<T> {
  return withContext(browser, { ...options, ...(baseURL ? { baseURL } : {}) }, use);
}

async function scrollToPanel(page: Page): Promise<void> {
  await page.evaluate(
    (margin) =>
      window.scrollTo(
        0,
        (document.querySelector('.contact-timezone') as HTMLElement).getBoundingClientRect().top +
          window.scrollY -
          margin,
      ),
    SCROLL_MARGIN_PX,
  );
}

test.describe('the interactive shell keeps its height while an answer is pending', () => {
  for (const viewport of [PHONE, TABLET, DESKTOP]) {
    test(`at ${viewport.width}px the section is the same height idle, thinking and answered`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await freezeMotion(page);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/ask', async (route) => {
        await gate;
        await route.fulfill({
          status: 200,
          contentType: 'text/plain; charset=utf-8',
          headers: { 'X-Request-Id': 'layout-stability' },
          body: ASK_REPLY,
        });
      });
      await page.goto('/');
      await page.getByTestId('shell-form').scrollIntoViewIfNeeded();
      await waitForHydration(page, '[data-testid="shell-form"]');
      await settleFrames(page);
      const idle = await heightOf(page, '#sec-shell');

      await page.locator(SHELL_INPUT).fill('who is erik?');
      await page.keyboard.press('Enter');
      await page.waitForSelector(SHELL_LOADING);
      const thinking = await heightOf(page, '#sec-shell');
      await expect(page.getByRole('button', { name: 'Stop answer' })).toBeVisible();

      release();
      await page.waitForSelector(SHELL_LOADING, { state: 'detached' });
      const answered = await heightOf(page, '#sec-shell');

      expect(Math.abs(thinking - idle), `idle ${idle}, thinking ${thinking}`).toBeLessThan(
        SUBPIXEL_PX,
      );
      expect(Math.abs(answered - idle), `idle ${idle}, answered ${answered}`).toBeLessThan(
        SUBPIXEL_PX,
      );
    });
  }
});

test.describe('the measured section keeps its height when its data resolves', () => {
  for (const viewport of [PHONE, TABLET, DESKTOP]) {
    test(`at ${viewport.width}px the loading fallback and the resolved blocks are as tall`, async ({
      browser,
      baseURL,
    }) => {
      const loading = await inContext(
        browser,
        baseURL,
        { viewport, javaScriptEnabled: false },
        async (fallback) => {
          const fallbackPage = await fallback.newPage();
          await fallbackPage.goto('/');
          return heightOf(fallbackPage, '#sec-live-metrics');
        },
      );

      const resolved = await inContext(browser, baseURL, { viewport }, async (live) => {
        await freezeMotion(live);
        const livePage = await live.newPage();
        await livePage.goto('/');
        await expect(livePage.locator(PENDING_DATA)).toHaveCount(0);
        await settleFrames(livePage);
        return heightOf(livePage, '#sec-live-metrics');
      });

      expect(Math.abs(resolved - loading), `loading ${loading}, resolved ${resolved}`).toBeLessThan(
        SUBPIXEL_PX,
      );
    });
  }
});

test.describe('the timezone panel keeps its height when the live panel mounts', () => {
  for (const { name, path, locale, timezoneId } of LOCALES) {
    for (const viewport of TIMEZONE_PANEL_VIEWPORTS) {
      test(`${name} at ${viewport.width}px: static and live panel are as tall`, async ({
        browser,
        baseURL,
      }) => {
        const before = await inContext(
          browser,
          baseURL,
          { viewport, locale, timezoneId, javaScriptEnabled: false },
          async (fallback) => {
            const fallbackPage = await fallback.newPage();
            await fallbackPage.goto(path);
            return heightOf(fallbackPage, '.ctz-host');
          },
        );

        const after = await inContext(
          browser,
          baseURL,
          { viewport, locale, timezoneId },
          async (live) => {
            await freezeMotion(live);
            const livePage = await live.newPage();
            await livePage.clock.setFixedTime(FIXED_NOW);
            await livePage.goto(path);
            await scrollToPanel(livePage);
            await expect(livePage.getByTestId('contact-timezone')).toBeVisible();
            await settleFrames(livePage);
            return heightOf(livePage, '.ctz-host');
          },
        );

        expect(Math.abs(after - before), `static ${before}, live ${after}`).toBeLessThan(
          SUBPIXEL_PX,
        );
      });
    }
  }
});
