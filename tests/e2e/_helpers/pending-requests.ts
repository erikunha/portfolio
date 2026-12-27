import { expect, type Page, type Request } from '@playwright/test';
import { settleFrames } from './geometry';
import { VITALS_BEACON_ROUTE } from './vitals-stub';

const ANSWER_TIMEOUT_MS = 20_000;
const FRAMES_AFTER_THE_LAST_ANSWER = 2;
const BEACON_PATH = VITALS_BEACON_ROUTE.replace('**', '');

export function trackPendingRequests(page: Page): { answered(): Promise<void> } {
  const pending = new Set<Request>();
  const settle = (request: Request) => pending.delete(request);
  page.on('request', (request) => {
    if (new URL(request.url()).pathname !== BEACON_PATH) pending.add(request);
  });
  page.on('requestfinished', settle);
  page.on('requestfailed', settle);

  const nonePending = () =>
    expect
      .poll(() => [...pending].map((request) => request.url()), {
        message: 'every request of the page, the vitals beacon aside, gets an answer',
        timeout: ANSWER_TIMEOUT_MS,
      })
      .toEqual([]);

  return {
    async answered() {
      await page.waitForLoadState('load');
      await nonePending();
      await settleFrames(page, FRAMES_AFTER_THE_LAST_ANSWER, 'the frames after the last answer');
      await nonePending();
    },
  };
}
