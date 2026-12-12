import type { Page } from '@playwright/test';
import { WIDTH } from './_helpers/geometry';
import { waitForHydration } from './_helpers/hydration';
import { expect, test } from './_helpers/test';

const HOME_ROUTES = ['/', '/pt'] as const;
const HYDRATION_MISMATCH = /Minified React error #(?:418|423|425)\b|hydrat/i;
const LAST_SERVER_RENDERED_LANDMARK = 'footer';
const SCROLL_STEP_SETTLE_MS = 120;
const STALE_RENDER_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const REPORTED_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const REPORTED_VIEWPORT = { width: WIDTH.PHONE_FIELD_REPORT, height: 900 };
const FAR_FROM_SERVER_TIME_ZONE = 'Pacific/Kiritimati';
const NON_LATIN_DIGIT_LOCALE = 'ar-EG';

function collectHydrationMismatches(page: Page): string[] {
  const mismatches: string[] = [];
  const record = (source: string, text: string) => {
    if (HYDRATION_MISMATCH.test(text)) mismatches.push(`${source}: ${text}`);
  };
  page.on('pageerror', (error) => record('pageerror', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') record('console', message.text());
  });
  return mismatches;
}

async function hydrateEveryBoundary(page: Page, route: string): Promise<void> {
  await page.goto(route);
  await waitForHydration(page, LAST_SERVER_RENDERED_LANDMARK);
  await page.evaluate(async (settleMs) => {
    const step = window.innerHeight;
    for (let top = 0; top < document.documentElement.scrollHeight; top += step) {
      window.scrollTo({ top, behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, settleMs));
    }
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  }, SCROLL_STEP_SETTLE_MS);
  await page.waitForLoadState('networkidle');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      }),
  );
}

test.describe('home hydration matches the server render @cross-browser', () => {
  for (const route of HOME_ROUTES) {
    test(`${route} hydrates with no mismatch on the project profile`, async ({ page }) => {
      const mismatches = collectHydrationMismatches(page);
      await hydrateEveryBoundary(page, route);
      expect(mismatches, 'React reported a hydration mismatch').toEqual([]);
    });
  }

  test.describe('a visitor far from the render in time, zone, locale and device', () => {
    test.use({
      userAgent: REPORTED_USER_AGENT,
      viewport: REPORTED_VIEWPORT,
      timezoneId: FAR_FROM_SERVER_TIME_ZONE,
      locale: NON_LATIN_DIGIT_LOCALE,
    });

    for (const route of HOME_ROUTES) {
      test(`${route} hydrates a days-old render with no mismatch`, async ({ page }) => {
        const mismatches = collectHydrationMismatches(page);
        await page.clock.install({ time: new Date(Date.now() + STALE_RENDER_AGE_MS) });
        await hydrateEveryBoundary(page, route);
        expect(mismatches, 'React reported a hydration mismatch').toEqual([]);
      });
    }
  });
});
