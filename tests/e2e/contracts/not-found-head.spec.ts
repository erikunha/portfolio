import type { Page } from 'playwright/test';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { expect, test } from '@/tests/e2e/_helpers/test';

/**
 * A 404 has to tell crawlers one thing: do not index. Next injects noindex for
 * a not-found page, so any robots or googlebot tag that says index next to it
 * is a contradiction, and Googlebot obeys its own tag over the generic one.
 */

const NOT_FOUND_STATUS = 404;
const NOT_FOUND_PATHS = ['/nope', '/pt/nope'];
const NOT_FOUND_HYDRATION_CONTROL = '.err-actions a';
const REAL_PATHS = ['/', '/pt', '/cv', '/pt/cv', '/summary', '/links', '/design-system'];

async function readRobotsHead(page: Page, path: string) {
  const response = await page.goto(path);
  if (response?.status() === NOT_FOUND_STATUS) {
    await waitForHydration(page, NOT_FOUND_HYDRATION_CONTROL);
  }
  const head = await page.evaluate(() => ({
    robots: [...document.querySelectorAll('meta[name="robots"]')].map((m) =>
      m.getAttribute('content'),
    ),
    googlebot: [...document.querySelectorAll('meta[name="googlebot"]')].map((m) =>
      m.getAttribute('content'),
    ),
    canonical: document.querySelectorAll('link[rel="canonical"]').length,
  }));
  return { status: response?.status(), ...head };
}

test.describe('robots directives in the built head', () => {
  for (const path of NOT_FOUND_PATHS) {
    test(`${path} serves one noindex tag and no canonical`, async ({ request }) => {
      const response = await request.get(path);
      const html = await response.text();
      expect(response.status()).toBe(NOT_FOUND_STATUS);
      expect(html.match(/<meta name="robots"[^>]*>/g)).toEqual([
        '<meta name="robots" content="noindex"/>',
      ]);
      expect(html).not.toContain('<meta name="googlebot"');
      expect(html).not.toContain('rel="canonical"');
    });

    test(`${path} stays noindex after hydration, with no tag that allows indexing`, async ({
      page,
    }) => {
      const head = await readRobotsHead(page, path);
      expect(head.status).toBe(NOT_FOUND_STATUS);
      expect(new Set(head.robots)).toEqual(new Set(['noindex']));
      expect(head.googlebot).toEqual([]);
      expect(head.canonical).toBe(0);
    });
  }

  for (const path of REAL_PATHS) {
    test(`${path} stays indexable`, async ({ page }) => {
      const head = await readRobotsHead(page, path);
      expect(head.status).toBe(200);
      expect(head.robots).toEqual(['index, follow']);
      expect(head.googlebot).toEqual(['index, follow, max-image-preview:large']);
    });
  }
});
