import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import desktop from '@/lighthouserc.json';
import mobile from '@/lighthouserc.mobile.json';

const APP_DIR = 'app';
const PAGE_FILE = /(^|\/)page\.(mdx?|[jt]sx?)$/;
const ROUTE_GROUP = /^\(.+\)$/;

const NOT_MEASURED: Record<string, string> = {
  '/[...missing]': 'answers 404 to any unknown address, so it has no page address to score',
  '/pt/[...missing]': 'answers 404 to any unknown pt address, so it has no page address to score',
};

const routeOf = (pageFile: string): string =>
  `/${pageFile
    .replace(PAGE_FILE, '')
    .split('/')
    .filter((segment) => segment !== '' && !ROUTE_GROUP.test(segment))
    .join('/')}`;

// behavioral-test-allow: the App Router derives routes from the page files on disk; the directory listing is the route table
const pageRoutes = readdirSync(APP_DIR, { recursive: true, encoding: 'utf8' })
  .filter((path) => PAGE_FILE.test(path))
  .map(routeOf);

const sitemapRoutes = sitemap().map((entry) => new URL(entry.url).pathname);

const publicRoutes = [...new Set([...pageRoutes, ...sitemapRoutes])].sort();

describe.each([
  ['desktop', desktop],
  ['mobile', mobile],
])('the %s Lighthouse profile and the pages of the site', (_name, config) => {
  const measured = new Set(config.ci.collect.url.map((url) => new URL(url).pathname));

  it('measures every page file and sitemap address that is not excepted', () => {
    const unmeasured = publicRoutes.filter(
      (route) => !measured.has(route) && !Object.hasOwn(NOT_MEASURED, route),
    );
    expect(unmeasured).toEqual([]);
  });

  it('excepts only pages that exist, are absent from the sitemap and are not measured', () => {
    for (const route of Object.keys(NOT_MEASURED)) {
      expect(pageRoutes, route).toContain(route);
      expect(sitemapRoutes, route).not.toContain(route);
      expect(measured.has(route), route).toBe(false);
    }
  });
});
