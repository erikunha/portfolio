import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HOME_PATH = '/pt';
const NEXT_PATH = '/pt/summary';
const CHUNK_GLOB = '**/_next/static/chunks/**/*.js';
const LAST_SECTION = '#sec-contact';
const SLOW_DOCUMENT_MS = 1_500;

test('opens the next page when the visitor leaves while a section script is loading', {
  tag: '@cross-browser',
}, async ({ page, request }) => {
  const homeHtml = await (await request.get(HOME_PATH)).text();
  const lazyScriptRequested = Promise.withResolvers<void>();
  const releaseScripts = Promise.withResolvers<void>();
  await page.route(CHUNK_GLOB, async (route) => {
    if (homeHtml.includes(new URL(route.request().url()).pathname)) return route.continue();
    lazyScriptRequested.resolve();
    await releaseScripts.promise;
    return route.abort();
  });
  await page.route(`**${NEXT_PATH}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_DOCUMENT_MS));
    return route.continue();
  });
  const documents: string[] = [];
  page.on('request', (sent) => {
    if (sent.isNavigationRequest() && sent.frame() === page.mainFrame()) {
      documents.push(new URL(sent.url()).pathname);
    }
  });

  try {
    await page.goto(HOME_PATH, { waitUntil: 'domcontentloaded' });
    await page.locator(LAST_SECTION).scrollIntoViewIfNeeded();
    await lazyScriptRequested.promise;
    await page.goto(NEXT_PATH, { waitUntil: 'domcontentloaded' });
  } finally {
    releaseScripts.resolve();
    await drainRoutes(page);
  }

  expect(new URL(page.url()).pathname).toBe(NEXT_PATH);
  expect(documents, 'recovery must not reload the page the visitor is leaving').toEqual([
    HOME_PATH,
    NEXT_PATH,
  ]);
});
