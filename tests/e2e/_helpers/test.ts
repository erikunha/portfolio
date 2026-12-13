import { type Browser, test as base } from '@playwright/test';
import { createStallGuard } from './navigation-stall';
import { stubVitalsBeacon } from './vitals-stub';

export * from '@playwright/test';

const guard = createStallGuard({
  browserName: (page) => page.context().browser()?.browserType().name(),
  testInfo: () => base.info(),
  now: () => Date.now(),
});

export const { guardContext, guardNavigation } = guard;

const isolatedBrowsers = new WeakSet<Browser>();

export function guardBrowser(browser: Browser): Browser {
  guard.guardBrowser(browser);
  if (isolatedBrowsers.has(browser)) return browser;
  isolatedBrowsers.add(browser);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    await stubVitalsBeacon(context);
    return context;
  };
  return browser;
}

type Use<T> = (value: T) => Promise<void>;
const isolateWorkerBrowser = async ({ browser }: { browser: Browser }, use: Use<Browser>) =>
  use(guardBrowser(browser));
const workerScope: { scope: 'worker' } = { scope: 'worker' };

export const test = base.extend({
  ...guard.fixtures,
  browser: [isolateWorkerBrowser, workerScope] as [typeof isolateWorkerBrowser, typeof workerScope],
});
