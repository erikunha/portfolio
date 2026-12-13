import type { BrowserContext } from '@playwright/test';

const BOUNDARY_SWAP = /\$RC\("B:/g;
const BOUNDARY_HELD = 'void("B:';
const APP_SCRIPT = /\/_next\/static\/.*\.js/;

export async function holdBoundaries(context: BrowserContext): Promise<void> {
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (request.resourceType() === 'script' && APP_SCRIPT.test(request.url())) {
      await route.abort();
      return;
    }
    if (request.resourceType() !== 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const body = (await response.text()).replace(BOUNDARY_SWAP, BOUNDARY_HELD);
    await route.fulfill({ response, body });
  });
}
