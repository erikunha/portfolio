import type { BrowserContext } from '@playwright/test';

export const VITALS_BEACON_ROUTE = '**/api/vitals';
export const VITALS_STUB_STATUS = 204;

export async function stubVitalsBeacon(context: Pick<BrowserContext, 'route'>): Promise<void> {
  await context.route(VITALS_BEACON_ROUTE, (route) =>
    route.fulfill({ status: VITALS_STUB_STATUS }),
  );
}
