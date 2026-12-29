import { AUTOMATED_LOAD_BODY } from '@/features/measured/wire/metrics';
import { waitForLcpCandidate } from '@/tests/e2e/_helpers/lcp';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import {
  CHUNK_MARKER,
  handedOverPayloads,
  hideAndReturn,
  loadWithReporter,
  POLL_TIMEOUT_MS,
  presentAsPerson,
  VITALS_ROUTE,
  type VitalsPost,
  waitForDelivery,
} from '@/tests/e2e/_helpers/vitals-beacon';

const LEAVE_TARGET = '/robots.txt';

async function leaveAndReadBeacons(page: Page): Promise<string[][]> {
  await page.goto(LEAVE_TARGET);
  const payloads = await handedOverPayloads(page);
  return payloads.map((payload) => payload.metrics.map((metric) => String(metric.name)).sort());
}

test.describe('field vitals beacon', () => {
  test.afterEach(({ page }) => drainRoutes(page));

  test('sends first-party beacons with LCP attribution after an interaction, loading after LCP', async ({
    page,
  }) => {
    const posts: VitalsPost[] = [];
    await page.route(VITALS_ROUTE, async (route) => {
      const request = route.request();
      posts.push({
        resourceType: request.resourceType(),
        contentType: request.headers()['content-type'] ?? '',
        body: JSON.parse(request.postData() ?? '{}'),
      });
      await route.fulfill({ status: 200, json: { ok: true, requestId: 'e2e' } });
    });
    await presentAsPerson(page);
    await page.addInitScript(() => {
      const win = window as unknown as { __lcp: { startTime: number }[] };
      win.__lcp = [];
      new PerformanceObserver((list) => {
        win.__lcp.push(...list.getEntries());
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    });

    await gotoSettled(page, '/?utm_source=secret#frag');
    await waitForLcpCandidate(page);

    await expect
      .poll(
        async () => {
          await page.mouse.click(5, 5);
          await hideAndReturn(page);
          return posts.some((post) => post.body.metrics.some((metric) => metric.name === 'LCP'));
        },
        { timeout: POLL_TIMEOUT_MS },
      )
      .toBe(true);

    for (const post of posts) {
      expect(post.resourceType).toBe('ping');
      expect(post.contentType).toContain('application/json');
      expect(post.body.path).toBe('/');
      expect(JSON.stringify(post.body)).not.toMatch(/utm|secret|frag/);
    }
    const lcp = posts.flatMap((post) => post.body.metrics).find((metric) => metric.name === 'LCP');
    expect(lcp).toMatchObject({
      value: expect.any(Number),
      ttfb: expect.any(Number),
      loadDelay: expect.any(Number),
      loadDuration: expect.any(Number),
      renderDelay: expect.any(Number),
      tag: expect.stringMatching(/^[a-z][a-z0-9]*$/),
    });

    const timing = await page.evaluate(async (marker) => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const lcpEntries = (window as unknown as { __lcp: { startTime: number }[] }).__lcp;
      const lastLcpStart = Math.max(...lcpEntries.map((entry) => entry.startTime));
      const late = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(
        (entry) => entry.initiatorType === 'script' && entry.startTime >= nav.loadEventEnd,
      );
      const chunkStarts: number[] = [];
      for (const entry of late) {
        const text = await (await fetch(entry.name)).text();
        if (text.includes(marker)) chunkStarts.push(entry.startTime);
      }
      return { loadEventEnd: nav.loadEventEnd, lastLcpStart, chunkStarts };
    }, CHUNK_MARKER);

    expect(timing.chunkStarts.length).toBeGreaterThan(0);
    for (const start of timing.chunkStarts) {
      expect(start).toBeGreaterThanOrEqual(timing.loadEventEnd);
      expect(start).toBeGreaterThan(timing.lastLcpStart);
    }
  });

  test('hands LCP to the beacon when the visitor navigates away without any input', async ({
    page,
  }) => {
    await loadWithReporter(page);

    expect((await leaveAndReadBeacons(page)).flat()).toContain('LCP');
  });

  test('sends one beacon with every metric when the visitor clicks and then navigates away', async ({
    page,
  }) => {
    await loadWithReporter(page);
    await page.mouse.click(5, 5);
    await waitForDelivery(page, 'first-input');
    await page.evaluate(
      () => new Promise<void>((resolve) => requestIdleCallback(() => resolve(), { timeout: 5000 })),
    );

    expect(await leaveAndReadBeacons(page)).toEqual([['CLS', 'INP', 'LCP']]);
  });

  test('hands INP to the beacon when the visitor leaves before the browser turns idle', async ({
    page,
  }) => {
    await loadWithReporter(page);
    await page.evaluate(() => {
      window.requestIdleCallback = () => 0;
    });
    await page.mouse.click(5, 5);
    await waitForDelivery(page, 'first-input');

    expect((await leaveAndReadBeacons(page)).flat()).toContain('INP');
  });

  test('sends nothing while the page stays visible', async ({ page }) => {
    await presentAsPerson(page);
    const posts: string[] = [];
    await page.route(VITALS_ROUTE, (route) => {
      posts.push(route.request().url());
      return route.fulfill({ status: 200, json: { ok: true } });
    });

    await gotoSettled(page, '/');
    await page.mouse.click(5, 5);
    await page.evaluate(
      () => new Promise<void>((resolve) => requestIdleCallback(() => resolve(), { timeout: 5000 })),
    );

    expect(posts).toHaveLength(0);
  });

  test('sends only one count-only beacon when the browser is automated, even after a hide', async ({
    page,
  }) => {
    const bodies: string[] = [];
    await page.route(VITALS_ROUTE, (route) => {
      bodies.push(route.request().postData() ?? '');
      return route.fulfill({ status: 200, json: { ok: true } });
    });

    await page.addInitScript(() => {
      const win = window as unknown as { __beaconCalls: number };
      win.__beaconCalls = 0;
      const send = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => {
        win.__beaconCalls += 1;
        return send(url, data);
      };
    });

    await gotoSettled(page, '/');
    expect(await page.evaluate(() => navigator.webdriver)).toBe(true);
    await waitForLcpCandidate(page);
    await page.mouse.click(5, 5);
    await expect.poll(() => bodies.length, { timeout: POLL_TIMEOUT_MS }).toBe(1);
    const calls = await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
      return new Promise<number>((resolve) => {
        setTimeout(() => resolve((window as unknown as { __beaconCalls: number }).__beaconCalls));
      });
    });

    expect(calls).toBe(1);
    expect(bodies).toEqual([JSON.stringify(AUTOMATED_LOAD_BODY)]);
  });
});
