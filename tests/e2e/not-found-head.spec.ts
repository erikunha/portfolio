import type { Page } from 'playwright/test';
import { expect, test } from './_helpers/test';

/**
 * A 404 has to tell crawlers one thing: do not index. Next injects noindex for
 * a not-found page, so any robots or googlebot tag that says index next to it
 * is a contradiction, and Googlebot obeys its own tag over the generic one.
 */

const NOT_FOUND_PATHS = ['/nope', '/pt/nope'];
const REAL_PATHS = ['/', '/pt', '/cv', '/pt/cv', '/summary', '/links', '/design-system'];

async function readRobotsHead(page: Page, path: string) {
  const response = await page.goto(path);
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
    test(`${path} emits one noindex robots tag, no index directive and no canonical`, async ({
      page,
    }) => {
      const head = await readRobotsHead(page, path);
      expect(head.status).toBe(404);
      expect(head.robots).toHaveLength(1);
      expect(head.robots[0]).toContain('noindex');
      expect(head.googlebot.join(' ')).not.toMatch(/(^|[\s,])index/);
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
