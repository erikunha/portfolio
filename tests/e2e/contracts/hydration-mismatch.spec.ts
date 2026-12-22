import type { Page } from '@playwright/test';
import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { collectHydrationMismatches } from '@/tests/e2e/_helpers/hydration-health';
import { mountDeferredIslands } from '@/tests/e2e/_helpers/surfaces';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HOME_ROUTES = ['/', '/pt'] as const;
const LAST_SERVER_RENDERED_LANDMARK = 'footer';
const FRAMES_PER_SCROLL_STEP = 2;
const STALE_RENDER_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const REPORTED_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const REPORTED_VIEWPORT = { width: WIDTH.PHONE_FIELD_REPORT, height: 900 };
const FAR_FROM_SERVER_TIME_ZONE = 'Pacific/Kiritimati';
const NON_LATIN_DIGIT_LOCALE = 'ar-EG';

async function scrollAndSettle(page: Page, top: number) {
  const view = await page.evaluate((y) => {
    window.scrollTo({ top: y, behavior: 'instant' });
    return { step: window.innerHeight, height: document.documentElement.scrollHeight };
  }, top);
  await settleFrames(page, FRAMES_PER_SCROLL_STEP, `the frames after scrolling to ${top}`);
  return view;
}

async function hydrateEveryBoundary(page: Page, route: string): Promise<void> {
  await page.goto(route);
  await waitForHydration(page, LAST_SERVER_RENDERED_LANDMARK);
  let view = await scrollAndSettle(page, 0);
  for (let top = view.step; top < view.height; top += view.step) {
    view = await scrollAndSettle(page, top);
  }
  await scrollAndSettle(page, view.height);
  await mountDeferredIslands(page);
  await page.waitForLoadState('networkidle');
  await settleFrames(page, 1, 'the frame after the hydrated page went idle');
  await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}

interface VisitorProfile {
  name: string;
  options: {
    userAgent?: string;
    viewport?: { width: number; height: number };
    timezoneId?: string;
    locale?: string;
  };
  staleClock: boolean;
}

const farViewport = (width: number) => ({ width, height: REPORTED_VIEWPORT.height });

const FAR_VISITOR_OPTIONS = {
  userAgent: REPORTED_USER_AGENT,
  viewport: REPORTED_VIEWPORT,
  timezoneId: FAR_FROM_SERVER_TIME_ZONE,
  locale: NON_LATIN_DIGIT_LOCALE,
};

const VISITOR_PROFILES: readonly VisitorProfile[] = [
  {
    name: 'a visitor far from the render in time, zone, locale and device',
    options: FAR_VISITOR_OPTIONS,
    staleClock: true,
  },
  ...[WIDTH.PHONE_ANDROID_LARGE, WIDTH.PHONE_MAX].map((width) => ({
    name: `the same far visitor at ${width}px`,
    options: { ...FAR_VISITOR_OPTIONS, viewport: farViewport(width) },
    staleClock: true,
  })),
  {
    name: 'a visitor whose only difference is the time zone',
    options: { timezoneId: FAR_FROM_SERVER_TIME_ZONE },
    staleClock: false,
  },
  {
    name: 'a visitor whose only difference is the locale',
    options: { locale: NON_LATIN_DIGIT_LOCALE },
    staleClock: false,
  },
  {
    name: 'a visitor whose only difference is a days-old render',
    options: {},
    staleClock: true,
  },
  {
    name: 'a visitor whose only difference is the reported user agent and width',
    options: { userAgent: REPORTED_USER_AGENT, viewport: REPORTED_VIEWPORT },
    staleClock: false,
  },
];

test.describe('home hydration matches the server render @cross-browser', () => {
  for (const route of HOME_ROUTES) {
    test(`${route} hydrates with no mismatch on the project profile`, async ({ page }) => {
      const mismatches = collectHydrationMismatches(page);
      await hydrateEveryBoundary(page, route);
      expect(mismatches, 'React reported a hydration mismatch').toEqual([]);
    });
  }

  for (const profile of VISITOR_PROFILES) {
    test.describe(profile.name, () => {
      test.use(profile.options);

      for (const route of HOME_ROUTES) {
        test(`${route} hydrates with no mismatch`, async ({ page }) => {
          const mismatches = collectHydrationMismatches(page);
          if (profile.staleClock) {
            await page.clock.install({ time: new Date(Date.now() + STALE_RENDER_AGE_MS) });
          }
          await hydrateEveryBoundary(page, route);
          expect(mismatches, 'React reported a hydration mismatch').toEqual([]);
        });
      }
    });
  }
});
