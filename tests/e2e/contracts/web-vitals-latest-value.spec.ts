import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';
import {
  handedOverAfterHide,
  loadWithReporter,
  POLL_TIMEOUT_MS,
  waitForDelivery,
} from '@/tests/e2e/_helpers/vitals-beacon';

const SLOWER_BY_MS = 600;
const CLIENT_PATH = '/links/en';

test.describe('field vitals latest value', () => {
  test.afterEach(({ page }) => drainRoutes(page));

  test('sends a slower INP again under the same id after the visitor returns', {
    tag: '@cross-browser',
  }, async ({ page }) => {
    const everyBeaconAnswered = await loadWithReporter(page);
    await page.mouse.click(5, 5);
    await waitForDelivery(page, 'first-input');
    await expect
      .poll(async () => (await handedOverAfterHide(page, 'INP')).length, {
        timeout: POLL_TIMEOUT_MS,
      })
      .toBe(1);

    const [early] = await handedOverAfterHide(page, 'INP');
    const slowMs = Number(early?.value) + SLOWER_BY_MS;
    await page.evaluate((ms) => {
      document.addEventListener('click', () => {
        const end = performance.now() + ms;
        while (performance.now() < end);
      });
    }, slowMs);
    await page.mouse.click(5, 5);
    await expect
      .poll(async () => Number((await handedOverAfterHide(page, 'INP')).at(-1)?.value), {
        timeout: POLL_TIMEOUT_MS,
      })
      .toBeGreaterThanOrEqual(slowMs);

    const [first, ...updates] = await handedOverAfterHide(page, 'INP');
    expect(updates.length).toBeGreaterThan(0);
    expect(first?.id).toMatch(/^\d{13}$/);
    expect(updates.map(({ id }) => id)).toEqual(updates.map(() => first?.id));
    await everyBeaconAnswered();
  });

  test('names the measured page for an LCP sent after a client navigation', {
    tag: '@cross-browser',
  }, async ({ page }) => {
    const everyBeaconAnswered = await loadWithReporter(page);
    await page.evaluate((path) => window.history.pushState({}, '', path), CLIENT_PATH);

    await expect
      .poll(
        async () => {
          await page.mouse.click(5, 5);
          return (await handedOverAfterHide(page, 'LCP')).map(({ path }) => path);
        },
        { timeout: POLL_TIMEOUT_MS },
      )
      .toEqual(['/']);
    await everyBeaconAnswered();
  });
});
