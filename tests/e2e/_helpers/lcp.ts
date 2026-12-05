import type { Page } from '@playwright/test';

const LCP_ENTRY_TYPE = 'largest-contentful-paint';
const LCP_CANDIDATE_TIMEOUT_MS = 10_000;
const LCP_CANDIDATE_MISSING =
  'no largest-contentful-paint entry arrived: the first input ends LCP observation, so a page measured for LCP must paint its candidate before any input';

export async function waitForLcpCandidate(page: Page): Promise<void> {
  await page.evaluate(
    ([type, timeoutMs, message]) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error(message));
        }, timeoutMs);
        const observer = new PerformanceObserver(() => {
          clearTimeout(timer);
          observer.disconnect();
          resolve();
        });
        observer.observe({ type, buffered: true });
      }),
    [LCP_ENTRY_TYPE, LCP_CANDIDATE_TIMEOUT_MS, LCP_CANDIDATE_MISSING] as const,
  );
}
