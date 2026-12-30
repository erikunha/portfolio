import type { Page, Route } from '@playwright/test';
import { errorsContent } from '@/content/errors';
import { errorsClientContent } from '@/content/errors-client';
import { SITE_LOCALE } from '@/content/site-locale';
import { CHUNK_RECOVERY_STORAGE_KEY } from '@/lib/errors/chunk-load-recovery.client';
import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const MISSING_ROUTE = '/this-route-does-not-exist';
const NOT_FOUND_STATUS = 404;
const { notFound } = errorsContent[SITE_LOCALE.en];
const WAY_OUT_COUNT = 4;

test.describe('404 route', { tag: '@cross-browser' }, () => {
  test('answers with status 404 and the way out', async ({ page }) => {
    const response = await page.goto(MISSING_ROUTE);
    expect(response?.status()).toBe(NOT_FOUND_STATUS);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(notFound.title);
    await expect(page.getByText(MISSING_ROUTE)).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'go home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  test('go home returns to the portfolio', async ({ page }) => {
    await page.goto(MISSING_ROUTE);
    await waitForHydration(page, 'h1');
    await page.getByRole('main').getByRole('link', { name: 'go home' }).click();
    await page.waitForURL('**/');
    await expect(page.locator('[data-testid="hero-name"]').first()).toBeAttached();
  });

  test('puts keyboard focus on the heading', async ({ page }) => {
    await page.goto(MISSING_ROUTE);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });
  test('the other ways out read as links, not plain text', async ({ page }) => {
    await page.goto(MISSING_ROUTE);
    await waitForHydration(page, 'h1');
    const links = page.locator('main .err-say');
    await expect(links).toHaveCount(WAY_OUT_COUNT);
    for (const link of await page.locator('main .err-say:not(.err-say-lead) span').all()) {
      const decoration = await link.evaluate((el) => getComputedStyle(el).textDecorationLine);
      expect(decoration, 'a way out in the sentence is underlined').toContain('underline');
    }
  });
});

test('the 404 heading takes focus for the announcement without painting a ring', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await page.setViewportSize({ width: WIDTH.PHONE_COMPACT, height: 812 });
  await page.goto('/route-that-does-not-exist');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toBeFocused();
  expect(
    await heading.evaluate((element) => getComputedStyle(element).outlineStyle),
    'a programmatic focus target with tabindex=-1 is not keyboard reachable, so no ring',
  ).toBe('none');
});

const SCROLL_TOLERANCE_PX = 0;
const NARROW_ERROR_VIEWPORTS = [
  { width: WIDTH.PHONE_NARROW, height: 700 },
  { width: WIDTH.PHONE, height: 844 },
  { width: WIDTH.TABLET, height: 1024 },
  { width: WIDTH.DESKTOP, height: 720 },
];

for (const { width, height } of NARROW_ERROR_VIEWPORTS) {
  test(`the 404 page does not scroll when its content fits at ${width}x${height}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(MISSING_ROUTE);
    await waitForHydration(page, 'h1');
    const overflow = await page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      return root.scrollHeight - root.clientHeight;
    });
    expect(
      overflow,
      'a min-height that adds chrome the page already reserves makes a short 404 scroll by a pixel or more',
    ).toBeLessThanOrEqual(SCROLL_TOLERANCE_PX);
  });
}

const CONTACT_CHUNK_MARKER = 'contact-send';
const CONTACT_SECTION = '#sec-contact';
const CONTACT_FORM = '[data-testid="contact-form"]';
const TAP_TARGET_PX = 44;
const CHUNK_GLOB = '**/_next/static/chunks/**/*.js';
const HEAD_METHOD = 'HEAD';
const DOCUMENT_LOADS_WITHOUT_RECOVERY = 1;
const DOCUMENT_LOADS_WITH_ONE_RECOVERY = 2;
const ISLAND_LOAD_TIMEOUT_MS = 20_000;
const RETRY_LABEL = errorsClientContent[SITE_LOCALE.en].retryLabel;
const FORM_NOT_LOADED = errorsClientContent[SITE_LOCALE.en].notLoaded.form;

type ScriptFailure = Record<'script' | 'headers', (route: Route) => Promise<void>>;

const answerGone = (route: Route) => route.fulfill({ status: NOT_FOUND_STATUS });
const REMOVED_BY_A_DEPLOY: ScriptFailure = { script: answerGone, headers: answerGone };
const DROPPED_BY_THE_NETWORK: ScriptFailure = {
  script: (route) => route.abort(),
  headers: (route) => route.continue(),
};

async function failContactScript(page: Page, failure: ScriptFailure): Promise<void> {
  let contactScript: string | undefined;
  await page.route(CHUNK_GLOB, async (route) => {
    const request = route.request();
    if (request.method() === HEAD_METHOD) {
      return request.url() === contactScript ? failure.headers(route) : route.continue();
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes(CONTACT_CHUNK_MARKER)) return route.fulfill({ response, body });
    contactScript = request.url();
    return failure.script(route);
  });
}

test.describe('crashed island', { tag: '@cross-browser' }, () => {
  let timeline: string[] = [];

  test.beforeEach(({ page }) => {
    timeline = [];
    const startedAt = Date.now();
    const note = (event: string) => timeline.push(`${Date.now() - startedAt}ms ${event}`);
    page.on('request', (request) => {
      if (request.isNavigationRequest()) note(`document requested ${request.url()}`);
    });
    page.on('domcontentloaded', () => note('domcontentloaded'));
    page.on('console', (message) => {
      if (message.text().includes('ChunkLoadError')) note('chunk load error');
    });
  });

  test.afterEach(async ({ page }, testInfo) => {
    await testInfo.attach('island-timeline', {
      body: timeline.join('\n'),
      contentType: 'text/plain',
    });
    await drainRoutes(page);
  });

  test('reloads once, then offers a retry, and a dashed box with a 44px reload once it fails', async ({
    page,
  }) => {
    await failContactScript(page, REMOVED_BY_A_DEPLOY);
    let documentLoads = 0;
    page.on('domcontentloaded', () => {
      documentLoads += 1;
    });
    let confirmations = 0;
    page.on('response', (response) => {
      if (response.request().method() === HEAD_METHOD) confirmations += 1;
    });
    await page.goto('/');
    await scrollToCenter(page.locator(CONTACT_SECTION));
    await expect
      .poll(() => confirmations, {
        message: 'each document asks the server once whether the failed script is gone',
        timeout: ISLAND_LOAD_TIMEOUT_MS,
      })
      .toBe(DOCUMENT_LOADS_WITH_ONE_RECOVERY);
    expect(
      await page.evaluate((key) => sessionStorage.getItem(key), CHUNK_RECOVERY_STORAGE_KEY),
      'the second document load is the recovery reload, not another navigation',
    ).not.toBeNull();
    await page.waitForLoadState('load');
    await expect(
      page.locator(CONTACT_SECTION),
      'the recovery reload brings the reader back to the section',
    ).toBeInViewport();
    const retry = page
      .locator(CONTACT_SECTION)
      .getByRole('alert')
      .getByRole('button', { name: RETRY_LABEL });
    await expect(retry).toBeVisible({ timeout: ISLAND_LOAD_TIMEOUT_MS });
    expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(TAP_TARGET_PX);
    await retry.click();
    const fallback = page.locator('.eb-fallback');
    await expect(fallback).toBeVisible({ timeout: ISLAND_LOAD_TIMEOUT_MS });
    await expect(fallback).toHaveAttribute('role', 'alert');
    await expect(fallback).toContainText(`! ${FORM_NOT_LOADED}`);
    expect(await fallback.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
    const reload = fallback.getByRole('button', { name: '[ RELOAD ]' });
    expect((await reload.boundingBox())?.height).toBeGreaterThanOrEqual(TAP_TARGET_PX);
    expect(documentLoads, 'the page reloads itself only once').toBe(
      DOCUMENT_LOADS_WITH_ONE_RECOVERY,
    );
  });

  test('keeps the page and loads in place on retry while the server still has the script', async ({
    page,
  }) => {
    await failContactScript(page, DROPPED_BY_THE_NETWORK);
    let documentLoads = 0;
    page.on('domcontentloaded', () => {
      documentLoads += 1;
    });
    const confirmation = page.waitForResponse(
      (response) => response.request().method() === HEAD_METHOD,
      { timeout: ISLAND_LOAD_TIMEOUT_MS },
    );
    await page.goto('/');
    const contact = page.locator(CONTACT_SECTION);
    await scrollToCenter(contact);
    expect((await confirmation).ok(), 'the server still has the script').toBe(true);
    const retry = contact.getByRole('alert').getByRole('button', { name: RETRY_LABEL });
    await expect(retry).toBeVisible();
    expect(
      await page.evaluate((key) => sessionStorage.getItem(key), CHUNK_RECOVERY_STORAGE_KEY),
    ).toBeNull();
    expect(documentLoads, 'the page does not reload itself').toBe(DOCUMENT_LOADS_WITHOUT_RECOVERY);

    await drainRoutes(page);
    await retry.click();
    await waitForHydration(page, CONTACT_FORM);
    await expect(page.locator(CONTACT_FORM)).toBeVisible();
    await expect(contact.getByRole('button', { name: RETRY_LABEL })).toHaveCount(0);
    expect(documentLoads, 'the retry asks for no document').toBe(DOCUMENT_LOADS_WITHOUT_RECOVERY);
  });
});
