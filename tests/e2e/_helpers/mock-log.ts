import type { Page, Route } from '@playwright/test';

export type ForgetMock =
  | 'happy'
  | 'not-found'
  | 'storage-unavailable'
  | 'rate-limit'
  | 'network-error'
  | 'held';

export const FORGET_RETRY_AFTER_S = 150;

export async function fulfillForget(
  route: Route,
  state: ForgetMock | undefined,
  release: Promise<void> = Promise.resolve(),
): Promise<void> {
  if (state === 'network-error') {
    await route.abort('internetdisconnected');
    return;
  }
  if (state === 'storage-unavailable') {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: false,
        requestId: crypto.randomUUID(),
        error: { code: 'storage_unavailable', message: 'storage unavailable' },
      }),
    });
    return;
  }
  if (state === 'rate-limit') {
    await route.fulfill({
      status: 429,
      contentType: 'application/json',
      headers: { 'Retry-After': String(FORGET_RETRY_AFTER_S) },
      body: JSON.stringify({
        ok: false,
        requestId: crypto.randomUUID(),
        error: { code: 'rate_limited', message: 'too many forget requests' },
      }),
    });
    return;
  }
  if (state === 'held') await release;
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, requestId: crypto.randomUUID() }),
  });
}

export type LogMockState = {
  log?: 'accept' | 'rate-limit' | 'storage-unavailable';
  forget?: ForgetMock;
};

export async function installLogMock(page: Page, state: LogMockState = {}): Promise<void> {
  await page.route('**/api/log', async (route) => {
    const s = state.log;

    if (s === 'accept') {
      await route.fulfill({ status: 204 });
      return;
    }

    if (s === 'rate-limit') {
      await route.fulfill({ status: 429 });
      return;
    }

    if (s === 'storage-unavailable') {
      await route.fulfill({ status: 502 });
      return;
    }

    await route.fulfill({ status: 204 });
  });

  await page.route('**/api/log/forget', (route) => fulfillForget(route, state.forget));
}
