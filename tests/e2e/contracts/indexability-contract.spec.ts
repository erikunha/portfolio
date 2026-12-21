import type { APIRequestContext } from 'playwright/test';
import { errorsContent } from '@/content/errors';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import {
  appPageRoutes,
  blocksIndexing,
  CATCH_ALL_PROBE,
  type Head,
  parseSitemap,
  pathOf,
  readHead,
  siteHost,
} from '@/tests/e2e/_helpers/indexability';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HREFLANG_X_DEFAULT = 'x-default';
const TRACKING_QUERY = '?utm_source=contract&utm_medium=test&ref=https://example.test';
const QUERY_SAMPLE_PATHS = ['/', '/pt', '/cv', '/links/en', '/design-system/tokens'];
const PERMANENT_REDIRECT = 308;
const PAGE_BUDGET_MS = 6000;

async function loadSitemap(request: APIRequestContext) {
  const response = await request.get('/sitemap.xml');
  expect(response.status()).toBe(200);
  return parseSitemap(await response.text());
}

function expectedPath(loc: string): string {
  return loc === social.site ? '/' : pathOf(loc);
}

test.describe('indexability contract over the sitemap', { tag: '@cross-browser' }, () => {
  test('every sitemap URL is served by an app route', async ({ request }) => {
    const entries = await loadSitemap(request);
    expect(entries.length).toBeGreaterThan(0);
    const routes = new Set(appPageRoutes('app'));
    for (const { loc } of entries) {
      expect.soft(routes.has(expectedPath(loc)), `${loc} has an app route`).toBe(true);
    }
  });

  test('every sitemap URL is a 200, indexable, self-canonical page with reciprocal hreflang', async ({
    page,
    request,
  }) => {
    const entries = await loadSitemap(request);
    test.setTimeout(entries.length * PAGE_BUDGET_MS);
    const heads = new Map<string, Head>();

    for (const { loc, alternates } of entries) {
      const head = await readHead(page, expectedPath(loc));
      heads.set(loc, head);
      const url = new URL(loc);
      const [canonical] = head.canonicals;

      expect.soft(head.status, `${loc} status`).toBe(200);
      expect.soft(head.redirected, `${loc} is served without a redirect`).toBe(false);
      expect
        .soft(blocksIndexing(head.robots, head.xRobotsTag), `${loc} is not noindex`)
        .toBe(false);
      expect.soft(head.canonicals, `${loc} declares one canonical`).toHaveLength(1);
      expect.soft(canonical, `${loc} canonical is the sitemap string`).toBe(loc);
      expect.soft(url.protocol, `${loc} is https`).toBe('https:');
      expect.soft(url.host, `${loc} is on the site host`).toBe(siteHost);
      expect.soft(url.search + url.hash, `${loc} carries no query or fragment`).toBe('');
      expect
        .soft(url.pathname === '/' || !url.pathname.endsWith('/'), `${loc} has no trailing slash`)
        .toBe(true);
      expect.soft(head.alternates, `${loc} hreflang matches the sitemap`).toEqual(alternates);
    }

    const locs = new Set(entries.map((entry) => entry.loc));
    for (const { loc, alternates } of entries) {
      const targets = Object.values(alternates);
      if (targets.length === 0) continue;
      expect.soft(targets, `${loc} lists itself as an alternate`).toContain(loc);
      expect.soft(alternates[HREFLANG_X_DEFAULT], `${loc} sets x-default`).toBeDefined();
      for (const target of targets) {
        expect.soft(locs.has(target), `${loc} alternate ${target} is in the sitemap`).toBe(true);
        expect
          .soft(Object.values(heads.get(target)?.alternates ?? {}), `${target} lists ${loc} back`)
          .toContain(loc);
      }
    }
  });

  test('a tracking query on a sitemap URL still names the clean URL as canonical', async ({
    page,
    request,
  }) => {
    const entries = await loadSitemap(request);
    const byPath = new Map(entries.map((entry) => [expectedPath(entry.loc), entry.loc]));
    for (const path of QUERY_SAMPLE_PATHS) {
      const loc = byPath.get(path);
      expect(loc, `${path} is in the sitemap`).toBeDefined();
      const head = await readHead(page, `${path === '/' ? '' : path}${TRACKING_QUERY}`);
      expect.soft(head.status, `${path} with query status`).toBe(200);
      expect.soft(head.canonicals, `${path} with query canonical`).toEqual([loc]);
    }
  });

  test('a trailing slash on a sitemap URL is a permanent redirect to the clean path', async ({
    request,
  }) => {
    const entries = await loadSitemap(request);
    for (const { loc } of entries) {
      const path = expectedPath(loc);
      if (path === '/') continue;
      const response = await request.get(`${path}/`, { maxRedirects: 0 });
      expect.soft(response.status(), `${path}/ status`).toBe(PERMANENT_REDIRECT);
      expect.soft(response.headers().location, `${path}/ location`).toBe(path);
    }
  });
});

test.describe('indexability contract over every app route', { tag: '@cross-browser' }, () => {
  const routes = appPageRoutes('app');

  test('the route table is not empty', () => {
    expect(routes.length).toBeGreaterThan(0);
  });

  for (const route of routes) {
    test(`${route} declares its own canonical or is not indexable`, async ({ page, request }) => {
      const head = await readHead(page, route);
      const blocked = blocksIndexing(head.robots, head.xRobotsTag);
      if (route.includes(CATCH_ALL_PROBE)) {
        expect(head.status, `${route} is an unknown address`).toBe(404);
        expect(blocked, `${route} is noindex`).toBe(true);
        expect(head.canonicals, `${route} names no canonical`).toEqual([]);
        expect(head.title, `${route} carries the 404 title`).toBe(
          errorsContent[route.startsWith('/pt') ? SITE_LOCALE.pt : SITE_LOCALE.en].notFound
            .metaTitle,
        );
        return;
      }
      expect(head.status, `${route} status`).toBe(200);
      if (blocked) return;
      const own = route === '/' ? social.site : `${social.site}${route}`;
      expect(head.canonicals, `${route} is indexable, so it names itself canonical`).toEqual([own]);
      const listed = (await loadSitemap(request)).map((entry) => entry.loc);
      expect(listed, `${route} is indexable, so the sitemap lists it`).toContain(own);
    });
  }
});
