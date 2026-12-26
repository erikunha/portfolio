import type { Page } from '@playwright/test';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HOME_PATH = '/pt';
const NEXT_PATH = '/pt/summary';
const CHUNK_GLOB = '**/_next/static/chunks/**/*.js';
const LAST_SECTION = '#sec-contact';
const CONTACT_FORM = '[data-testid="contact-form"]';
const HEAD_METHOD = 'HEAD';
const SLOW_DOCUMENT_MS = 6_000;

async function leaveWithPendingSectionScript(page: Page, homeHtml: string): Promise<string[]> {
  const lazyScriptRequested = Promise.withResolvers<void>();
  const releaseScripts = Promise.withResolvers<void>();
  await page.route(CHUNK_GLOB, async (route) => {
    const sent = route.request();
    if (sent.method() === HEAD_METHOD || homeHtml.includes(new URL(sent.url()).pathname)) {
      return route.continue();
    }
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
  return documents;
}

test('opens the next page when the visitor leaves while a section script is loading', {
  tag: '@cross-browser',
}, async ({ page, request }) => {
  const homeHtml = await (await request.get(HOME_PATH)).text();

  const documents = await leaveWithPendingSectionScript(page, homeHtml);

  expect(new URL(page.url()).pathname).toBe(NEXT_PATH);
  expect(documents, 'recovery must not reload the page the visitor is leaving').toEqual([
    HOME_PATH,
    NEXT_PATH,
  ]);
});

test('shows a working section when the visitor comes back', {
  tag: '@cross-browser',
}, async ({ page, request }) => {
  const homeHtml = await (await request.get(HOME_PATH)).text();
  const documents = await leaveWithPendingSectionScript(page, homeHtml);

  await page.goBack({ waitUntil: 'load' });
  await page.locator(LAST_SECTION).scrollIntoViewIfNeeded();
  await waitForHydration(page, CONTACT_FORM);

  await expect(page.locator(CONTACT_FORM)).toBeVisible();
  expect(documents, 'coming back must request the home document only once').toEqual([
    HOME_PATH,
    NEXT_PATH,
    HOME_PATH,
  ]);
});
