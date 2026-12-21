import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DS_ROUTES } from '@/app/(en)/design-system/_components/ds-nav';
import sitemap from '@/app/sitemap';
import desktop from '../lighthouserc.json';
import mobile from '../lighthouserc.mobile.json';

const LHCI_ORIGIN = 'http://localhost:3000';

describe('design-system routes reach every route list', () => {
  it('lists every design-system page on disk in the sidebar', () => {
    // behavioral-test-allow: the App Router derives routes from the page files on disk; the directory listing is the route table
    const pages = readdirSync('app/(en)/design-system', { recursive: true, encoding: 'utf8' })
      .filter((path) => /(^|\/)page\.(mdx|tsx)$/.test(path))
      .map((path) =>
        `/design-system/${path.replace(/\/?page\.(mdx|tsx)$/, '')}`.replace(/\/$/, ''),
      );
    expect(pages.length).toBeGreaterThan(0);
    expect([...pages].sort()).toEqual([...DS_ROUTES].sort());
  });

  it('lists every sidebar route in the sitemap', () => {
    const paths = sitemap().map((entry) => new URL(entry.url).pathname);
    for (const route of DS_ROUTES) expect(paths, route).toContain(route);
  });

  it.each([
    ['desktop', desktop],
    ['mobile', mobile],
  ])('audits every sidebar route in the %s Lighthouse config', (_name, config) => {
    const urls: string[] = config.ci.collect.url;
    for (const route of DS_ROUTES) expect(urls, route).toContain(`${LHCI_ORIGIN}${route}`);
  });

  it('derives the axe spec routes from the sidebar list', () => {
    // behavioral-test-allow: the Playwright spec cannot be imported under vitest; its route source is the assertion
    const spec = readFileSync('tests/a11y/axe.spec.ts', 'utf8');
    expect(spec).toContain(
      "import { DS_ROUTES } from '@/app/(en)/design-system/_components/ds-nav'",
    );
    expect(spec).not.toMatch(/const DS_ROUTES\s*=/);
  });

  it('derives the e2e spec routes from the sidebar groups', () => {
    // behavioral-test-allow: the Playwright spec cannot be imported under vitest; its route source is the assertion
    const spec = readFileSync('tests/e2e/layout/design-system-pages.spec.ts', 'utf8');
    expect(spec).toMatch(
      /import \{[^}]*\bDS_NAV_GROUPS\b[^}]*\} from '@\/app\/\(en\)\/design-system\/_components\/ds-nav'/,
    );
    expect(spec).not.toMatch(/const (DS|REFERENCE)_ROUTES\s*=\s*\[/);
  });
});
