import type { Browser, BrowserContext, BrowserContextOptions } from '@playwright/test';
import { drainRoutes } from './routes';

export async function withContext<T>(
  browser: Browser,
  options: BrowserContextOptions,
  use: (context: BrowserContext) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext(options);
  try {
    return await use(context);
  } finally {
    await drainRoutes(context);
    await context.close();
  }
}
