import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { readPageLogAfterWindow, waitForSameReading } from '@/tests/e2e/_helpers/observe-window';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, type Page, type Route, test } from '@/tests/e2e/_helpers/test';

const MAX_SWAP_SHIFT = 0.01;
const FONT_FILES = '**/*.woff2';
const FIRST_PAINT = 'first-contentful-paint';
const SHIFT_QUIET_GAP_MS = 500;
const SWAP_OBSERVATION_WINDOW_MS = 500;
const UNROUNDED_ADVANCES = '--font-render-hinting=none';
const ROUTES = [
  '/',
  '/pt',
  '/cv',
  '/summary',
  '/pt/summary',
  '/links',
  '/design-system/tokens',
  '/design-system/primitives/button',
] as const;
const VIEWPORT_SIZES = [
  { name: 'phone', ...VIEWPORTS.PHONE },
  { name: 'desktop', ...VIEWPORTS.DESKTOP },
] as const;

type ShiftRecord = { value: number; startTime: number };
type FontGate = { held: () => number; release: () => Promise<void> };

async function trackLayoutShift(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const shifts: ShiftRecord[] = [];
    Object.defineProperty(window, '__swapShifts', { value: shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) shifts.push({ value: shift.value, startTime: shift.startTime });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

function sumShiftsSince(shifts: readonly ShiftRecord[], since: number): number {
  return shifts
    .filter((shift) => shift.startTime >= since)
    .reduce((sum, shift) => sum + shift.value, 0);
}

async function holdFonts(page: Page): Promise<FontGate> {
  const waiting: Route[] = [];
  let released = false;
  await page.route(FONT_FILES, async (route) => {
    if (released) {
      await route.continue();
      return;
    }
    waiting.push(route);
  });
  return {
    held: () => waiting.length,
    release: async () => {
      released = true;
      await Promise.all(waiting.map((route) => route.continue()));
    },
  };
}

test.use({ launchOptions: { args: [UNROUNDED_ADVANCES] } });

test.describe('a web font that arrives after the first paint never moves the page', () => {
  test.afterEach(({ page }) => drainRoutes(page));

  for (const viewport of VIEWPORT_SIZES) {
    for (const route of ROUTES) {
      test(`${route} at ${viewport.width}px (${viewport.name}) shifts less than ${MAX_SWAP_SHIFT} on the swap`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await trackLayoutShift(page);
        const fonts = await holdFonts(page);
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
          (name) => performance.getEntriesByType('paint').some((entry) => entry.name === name),
          FIRST_PAINT,
        );
        await expect
          .poll(() => fonts.held(), {
            message: 'the page must paint in the fallback face while its web fonts are still held',
          })
          .toBeGreaterThan(0);
        await waitForSameReading(
          () =>
            page.evaluate(
              () => (window as unknown as { __swapShifts: unknown[] }).__swapShifts.length,
            ),
          SHIFT_QUIET_GAP_MS,
        );

        const releasedAt = await page.evaluate(() => performance.now());
        await fonts.release();
        await page.waitForLoadState('load');
        await page.evaluate(() => document.fonts.ready);
        const shifts = await readPageLogAfterWindow<ShiftRecord>(
          page,
          '__swapShifts',
          SWAP_OBSERVATION_WINDOW_MS,
        );

        expect(
          sumShiftsSince(shifts, releasedAt),
          'the fallback face must share the advance width of JetBrains Mono, so the swap keeps every line break and box where it was',
        ).toBeLessThan(MAX_SWAP_SHIFT);
      });
    }
  }
});
