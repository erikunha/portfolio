import { waitForLcpCandidate } from '@/tests/e2e/_helpers/lcp';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page } from '@/tests/e2e/_helpers/test';

export const VITALS_ROUTE = '**/api/vitals';
export const POLL_TIMEOUT_MS = 20_000;
export const CHUNK_MARKER = 'interactionId';
const SCRIPT_ROUTE = '**/_next/static/**/*.js*';
const HANDED_OVER_KEY = 'e2e-vitals-handed-over';

export async function presentAsPerson(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', {
      configurable: true,
      get: () => false,
    });
  });
}

export interface VitalsPost {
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

export async function waitForDelivery(page: Page, entryType: string): Promise<void> {
  await page.waitForFunction(
    (type) => (window as unknown as { __delivered: string[] }).__delivered.includes(type),
    entryType,
  );
}

export async function loadWithReporter(page: Page): Promise<() => Promise<void>> {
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

export async function handedOverPayloads(page: Page): Promise<VitalsPost['body'][]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), HANDED_OVER_KEY);
}

export async function hideAndReturn(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });
}

export async function handedOverAfterHide(
  page: Page,
  name: string,
): Promise<Record<string, unknown>[]> {
  await hideAndReturn(page);
  const payloads = await handedOverPayloads(page);
  return payloads.flatMap(({ path, metrics }) =>
    metrics.filter((metric) => metric.name === name).map((metric) => ({ ...metric, path })),
  );
}
