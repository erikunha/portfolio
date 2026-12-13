import type { BrowserContext, Page } from '@playwright/test';

export type Rewrite = (html: string, url: URL) => string;

export async function rewriteDocuments(
  target: Page | BrowserContext,
  rewrite: Rewrite,
): Promise<void> {
  await target.route('**/*', async (route) => {
    const request = route.request();
    if (request.resourceType() !== 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const body = rewrite(await response.text(), new URL(request.url()));
    await route.fulfill({ response, body });
  });
}
