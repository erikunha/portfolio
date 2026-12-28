import { AUTOMATED_LOAD_BODY } from '@/features/measured/wire/metrics';
import { waitForLcpCandidate } from '@/tests/e2e/_helpers/lcp';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const VITALS_ROUTE = '**/api/vitals';
const POLL_TIMEOUT_MS = 20_000;
const CHUNK_MARKER = 'interactionId';
const SCRIPT_ROUTE = '**/_next/static/**/*.js*';
const LEAVE_TARGET = '/robots.txt';
const HANDED_OVER_KEY = 'e2e-vitals-handed-over';
const SLOWER_BY_MS = 600;
const CLIENT_PATH = '/links/en';

async function presentAsPerson(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', {
      configurable: true,
      get: () => false,
    });
  });
}

interface VitalsPost {
  resourceType: string;
  contentType: string;
  body: { path: string; metrics: Record<string, unknown>[] };
}

async function recordHandedOverPayloads(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    const NativeBlob = window.Blob;
    window.Blob = class extends NativeBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (options?.type !== 'application/json') return;
        const seen = JSON.parse(localStorage.getItem(key) ?? '[]');
        localStorage.setItem(key, JSON.stringify([...seen, JSON.parse(String(parts?.[0]))]));
      }
    };
  }, HANDED_OVER_KEY);
}

async function holdReportingChunk(page: Page): Promise<() => void> {
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  await page.route(SCRIPT_ROUTE, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes(CHUNK_MARKER)) await released;
    await route.fulfill({ response, body });
  });
  return release;
}

async function watchDeliveries(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as { __delivered: string[] };
    win.__delivered = [];
    window.PerformanceObserver = class extends PerformanceObserver {
      constructor(callback: PerformanceObserverCallback) {
        super((list, observer) => {
          callback(list, observer);
          win.__delivered.push(...list.getEntries().map((entry) => entry.entryType));
        });
      }
    };
  });
}

async function waitForDelivery(page: Page, entryType: string): Promise<void> {
  await page.waitForFunction(
    (type) => (window as unknown as { __delivered: string[] }).__delivered.includes(type),
    entryType,
  );
}

async function loadWithReporter(page: Page): Promise<() => Promise<void>> {
  await presentAsPerson(page);
  await recordHandedOverPayloads(page);
  let answered = 0;
  await page.route(VITALS_ROUTE, async (route) => {
    await route.fulfill({ status: 200, json: { ok: true } });
    answered += 1;
  });
  const release = await holdReportingChunk(page);
  try {
    await gotoSettled(page, '/');
    await waitForLcpCandidate(page);
    await watchDeliveries(page);
  } finally {
    release();
  }
  await waitForDelivery(page, 'largest-contentful-paint');
  return async () => {
    const sent = (await handedOverPayloads(page)).length;
    await expect.poll(() => answered, { timeout: POLL_TIMEOUT_MS }).toBe(sent);
  };
}

async function handedOverPayloads(page: Page): Promise<VitalsPost['body'][]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), HANDED_OVER_KEY);
}

async function hideAndReturn(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });
}

async function handedOverAfterHide(page: Page, name: string): Promise<Record<string, unknown>[]> {
  await hideAndReturn(page);
  const payloads = await handedOverPayloads(page);
  return payloads.flatMap(({ path, metrics }) =>
    metrics.filter((metric) => metric.name === name).map((metric) => ({ ...metric, path })),
  );
}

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

  test('sends a slower INP again under the same id after the visitor returns @cross-browser', async ({
    page,
  }) => {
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

  test('names the measured page for an LCP sent after a client navigation @cross-browser', async ({
    page,
  }) => {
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
