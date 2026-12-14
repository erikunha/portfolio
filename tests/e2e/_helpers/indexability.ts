import { readdirSync } from 'node:fs';
import type { Page } from 'playwright/test';
import { social } from '@/content/social';

export type SitemapEntry = { loc: string; alternates: Record<string, string> };

export type Head = {
  status: number;
  title: string;
  redirected: boolean;
  xRobotsTag: string;
  robots: string[];
  canonicals: string[];
  alternates: Record<string, string>;
};

export const CATCH_ALL_PROBE = 'indexability-contract-probe';
const PAGE_FILE = /(^|\/)page\.(tsx|mdx)$/;
const ROUTE_GROUP = /^\(.*\)$/;
const DYNAMIC_SEGMENT = /^\[(\.\.\.)?.*\]$/;
const BLOCKING_DIRECTIVES = /(^|[\s,])(noindex|none)([\s,]|$)/i;

export const siteHost = new URL(social.site).host;

export function pathOf(url: string): string {
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
}

export function parseSitemap(xml: string): SitemapEntry[] {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, found]) => {
    const block = found ?? '';
    const loc = /<loc>([^<]*)<\/loc>/.exec(block)?.[1] ?? '';
    const alternates = Object.fromEntries(
      [...block.matchAll(/<xhtml:link\b[^>]*>/g)].map(([tag]) => [
        /hreflang="([^"]*)"/.exec(tag)?.[1] ?? '',
        /href="([^"]*)"/.exec(tag)?.[1] ?? '',
      ]),
    );
    return { loc, alternates };
  });
}

export function appPageRoutes(appDir: string): string[] {
  return readdirSync(appDir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split('\\').join('/'))
    .filter((file) => PAGE_FILE.test(file))
    .map((file) => file.replace(PAGE_FILE, '').split('/'))
    .filter((segments) => segments[0] !== 'api')
    .map((segments) =>
      segments
        .filter((segment) => segment !== '' && !ROUTE_GROUP.test(segment))
        .map((segment) => (DYNAMIC_SEGMENT.test(segment) ? CATCH_ALL_PROBE : segment)),
    )
    .map((segments) => `/${segments.join('/')}`)
    .sort();
}

export function blocksIndexing(directives: string[], xRobotsTag: string): boolean {
  return [...directives, xRobotsTag].some((value) => BLOCKING_DIRECTIVES.test(value));
}

export async function readHead(page: Page, path: string): Promise<Head> {
  const response = await page.goto(path, { waitUntil: 'load' });
  const dom = await page.evaluate(() => ({
    title: document.title,
    robots: [...document.querySelectorAll('meta[name="robots"], meta[name="googlebot"]')].map(
      (meta) => meta.getAttribute('content') ?? '',
    ),
    canonicals: [...document.querySelectorAll('link[rel="canonical"]')].map(
      (link) => link.getAttribute('href') ?? '',
    ),
    alternates: Object.fromEntries(
      [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((link) => [
        link.getAttribute('hreflang') ?? '',
        link.getAttribute('href') ?? '',
      ]),
    ),
  }));
  return {
    status: response?.status() ?? 0,
    redirected: response?.request().redirectedFrom() != null,
    xRobotsTag: response?.headers()['x-robots-tag'] ?? '',
    ...dom,
  };
}
