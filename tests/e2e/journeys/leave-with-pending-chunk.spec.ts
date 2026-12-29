import type { Page } from '@playwright/test';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HOME_PATH = '/pt';
const NEXT_PATH = '/pt/summary';
const CHUNK_GLOB = '**/_next/static/chunks/**/*.js';
const LAST_SECTION = '#sec-contact';
const CONTACT_FORM = '[data-testid="contact-form"]';
const HEAD_METHOD = 'HEAD';
const CHUNK_FAILURE = 'ChunkLoadError';
const LATE_RELOAD_WINDOW_MS = 6_000;

function oldPageReacted(page: Page, cancelsScriptOnLeaving: boolean): Promise<unknown> {
  if (cancelsScriptOnLeaving) {
    return page.waitForEvent('console', (message) => message.text().startsWith(CHUNK_FAILURE));
  }
  return page.waitForResponse((response) => response.request().method() === HEAD_METHOD);
}

async function leaveWithPendingSectionScript(
  page: Page,
  homeHtml: string,
  browserName: string,
): Promise<string[]> {
  const cancelsScriptOnLeaving = browserName === 'webkit';
  const lazyScriptRequested = Promise.withResolvers<void>();
  const releaseScripts = Promise.withResolvers<void>();
  const nextDocumentRequested = Promise.withResolvers<void>();
  const releaseNextDocument = Promise.withResolvers<void>();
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
    nextDocumentRequested.resolve();
    await releaseNextDocument.promise;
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
    await scrollToCenter(page.locator(LAST_SECTION));
    await lazyScriptRequested.promise;
    const reacted = oldPageReacted(page, cancelsScriptOnLeaving);
    const left = page.goto(NEXT_PATH, { waitUntil: 'domcontentloaded' });
    await nextDocumentRequested.promise;
    releaseScripts.resolve();
    await Promise.race([reacted, left]);
    if (cancelsScriptOnLeaving) {
      await new Promise((resolve) => setTimeout(resolve, LATE_RELOAD_WINDOW_MS));
    }
    releaseNextDocument.resolve();
    await left;
  } finally {
    releaseNextDocument.resolve();
    releaseScripts.resolve();
    await drainRoutes(page);
  }
  return documents;
}

test('opens the next page when the visitor leaves while a section script is loading', {
  tag: '@cross-browser',
}, async ({ page, request, browserName }) => {
  const homeHtml = await (await request.get(HOME_PATH)).text();

  const documents = await leaveWithPendingSectionScript(page, homeHtml, browserName);

  expect(new URL(page.url()).pathname).toBe(NEXT_PATH);
  expect(documents, 'recovery must not reload the page the visitor is leaving').toEqual([
    HOME_PATH,
    NEXT_PATH,
  ]);
});

test('shows a working section when the visitor comes back', {
  tag: '@cross-browser',
}, async ({ page, request, browserName }) => {
  const homeHtml = await (await request.get(HOME_PATH)).text();
  const documents = await leaveWithPendingSectionScript(page, homeHtml, browserName);

  await page.goBack({ waitUntil: 'load' });
  await scrollToCenter(page.locator(LAST_SECTION));
  await waitForHydration(page, CONTACT_FORM);

  await expect(page.locator(CONTACT_FORM)).toBeVisible();
  expect(documents, 'coming back must request the home document only once').toEqual([
    HOME_PATH,
    NEXT_PATH,
    HOME_PATH,
  ]);
});

const CONTACT_CHUNK_MARKER = 'contact-send';
const NOT_FOUND_STATUS = 404;
const ANSWER_SETTLE_MS = 1_000;
const LINKED_PATH = '/pt/cv';

test('follows a link clicked while the answer about a removed script is pending', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const asked = Promise.withResolvers<void>();
  const left = Promise.withResolvers<void>();
  let removed: string | undefined;
  await page.route('**/speculation-rules.json', (route) => route.abort());
  await page.route(CHUNK_GLOB, async (route) => {
    const sent = route.request();
    if (sent.method() === HEAD_METHOD) {
      if (sent.url() !== removed) return route.continue();
      asked.resolve();
      await left.promise;
      return route.fulfill({ status: NOT_FOUND_STATUS });
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes(CONTACT_CHUNK_MARKER)) return route.fulfill({ response, body });
    removed = sent.url();
    return route.fulfill({ status: NOT_FOUND_STATUS });
  });
  await page.route(`**${LINKED_PATH}`, async (route) => {
    left.resolve();
    await new Promise((resolve) => setTimeout(resolve, ANSWER_SETTLE_MS));
    return route.continue();
  });
  const documents: string[] = [];
  page.on('request', (sent) => {
    if (sent.isNavigationRequest() && sent.frame() === page.mainFrame()) {
      documents.push(new URL(sent.url()).pathname);
    }
  });

  await page.goto(HOME_PATH);
  await scrollToCenter(page.locator(LAST_SECTION));
  await asked.promise;
  await page.locator(`a[href="${LINKED_PATH}"]`).filter({ visible: true }).first().click();
  await page.waitForURL(`**${LINKED_PATH}`);
  await drainRoutes(page);

  expect(documents, 'the answer must not reload the page the visitor is leaving').toEqual([
    HOME_PATH,
    LINKED_PATH,
  ]);
});
