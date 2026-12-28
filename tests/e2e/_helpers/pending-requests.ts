import { expect, type Page, type Request } from '@playwright/test';
import { VITALS_BEACON_ROUTE } from './vitals-stub';

const ANSWER_TIMEOUT_MS = 20_000;
const QUIET_MS = 500;
const BEACON_PATH = VITALS_BEACON_ROUTE.replace('**', '');

const withoutFragment = (url: string): string => url.split('#')[0] ?? url;

export function trackPendingRequests(page: Page): { answered(): Promise<void> } {
  const pending = new Set<Request>();
  let lastChange = Date.now();
  let lastUrl = '';
  const add = (request: Request) => {
    if (new URL(request.url()).pathname === BEACON_PATH) return;
    if (request.isNavigationRequest()) {
      for (const earlier of pending) {
        if (earlier.isNavigationRequest() && earlier.frame() === request.frame()) {
          pending.delete(earlier);
        }
      }
    }
    pending.add(request);
    lastChange = Date.now();
    lastUrl = request.url();
  };
  const settle = (request: Request) => {
    if (pending.delete(request)) lastChange = Date.now();
  };
  page.on('request', add);
  page.on('requestfinished', settle);
  page.on('requestfailed', settle);
  page.on('worker', (worker) => {
    for (const request of pending) {
      if (withoutFragment(request.url()) === withoutFragment(worker.url())) settle(request);
    }
  });

  return {
    async answered() {
      await page.waitForLoadState('load');
      await expect
        .poll(
          () => ({
            unanswered: [...pending].map((request) => request.url()),
            stillRequesting: Date.now() - lastChange >= QUIET_MS ? null : lastUrl,
          }),
          {
            message: `every request of the page, the vitals beacon aside, is answered and none starts or ends for ${QUIET_MS} ms`,
            timeout: ANSWER_TIMEOUT_MS,
          },
        )
        .toEqual({ unanswered: [], stillRequesting: null });
    },
  };
}
