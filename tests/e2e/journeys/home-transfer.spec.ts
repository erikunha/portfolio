import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { gotoHydrated } from '@/tests/e2e/_helpers/hydration';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { expect, type Request, test } from '@/tests/e2e/_helpers/test';

const MEASURED_BYTES = 156_413;
const MARGIN_BYTES = 2_000;
const TRANSFER_LIMIT = MEASURED_BYTES + MARGIN_BYTES;
const HYDRATED_CONTROL = '.skip-to-content';
const RAIN_CANVAS = 'body > canvas';

function scriptTransfers() {
  return (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
    .filter(({ name }) => new URL(name).pathname.endsWith('.js'))
    .map(({ name, transferSize, encodedBodySize }) => ({
      url: name.split('#')[0],
      transferSize,
      encodedBodySize,
    }));
}

test.use({ viewport: VIEWPORTS.PHONE, isMobile: true, hasTouch: true });

for (const path of ['/', '/pt']) {
  test(`${path} stays within the phone JavaScript budget before scrolling`, async ({ page }) => {
    const network = trackPendingRequests(page);
    const scripts: Request[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'script' || new URL(request.url()).pathname.endsWith('.js')) {
        scripts.push(request);
      }
    });

    const document = await gotoHydrated(page, path, HYDRATED_CONTROL);
    expect(document?.ok()).toBe(true);
    await expect(page).toHaveURL(path);
    await expect(page.locator(RAIN_CANVAS)).toHaveCount(1);
    await network.answered();

    const pageScripts = await page.evaluate(scriptTransfers);
    const imports = (
      await Promise.all(page.workers().map((worker) => worker.evaluate(scriptTransfers)))
    ).flat();
    expect(pageScripts.length).toBeGreaterThan(0);
    expect(imports.length, 'the rain worker must report its imports').toBeGreaterThan(0);
    const transfers = [...pageScripts, ...imports];
    const responses = await Promise.all(scripts.map((request) => request.response()));
    for (const response of responses) {
      expect(response?.ok(), response?.url()).toBe(true);
      expect(response?.fromServiceWorker()).toBe(false);
    }
    expect(transfers.map(({ url }) => url).sort()).toEqual(
      scripts.map((request) => request.url().split('#')[0]).sort(),
    );
    for (const { url, transferSize, encodedBodySize } of transfers) {
      expect(transferSize, url).toBeGreaterThan(0);
      expect(encodedBodySize, url).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const bytes = transfers.reduce((total, entry) => total + entry.encodedBodySize, 0);
    expect(
      bytes,
      `${path} downloaded ${bytes} bytes of JavaScript before scrolling`,
    ).toBeLessThanOrEqual(TRANSFER_LIMIT);
  });
}
