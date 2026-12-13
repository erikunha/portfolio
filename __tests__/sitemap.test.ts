import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { social } from '@/content/social';

describe('sitemap()', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns an array of sitemap entries', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const entries = sitemap();
    expect(Array.isArray(entries)).toBe(true);
    expect(entries.length).toBeGreaterThan(0);
  });

  it('includes the home URL entry', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const entries = sitemap();
    const home = entries.find((e) => e.url === social.site);
    expect(home).toBeDefined();
    expect(home?.priority).toBe(1);
  });

  it('includes design-system section URLs', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const entries = sitemap();
    const dsUrls = entries.filter((e) => e.url.includes('/design-system'));
    expect(dsUrls.length).toBeGreaterThanOrEqual(5);
  });

  it('lists the CV and summary reading views', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const urls = sitemap().map((e) => e.url);
    expect(urls).toContain(`${social.site}/cv`);
    expect(urls).toContain(`${social.site}/summary`);
  });

  it('dates every URL from the ledger of the files that render it', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const { default: ledger } = await import('@/app/_lib/sitemap-lastmod.json');
    const dates = Object.fromEntries(
      Object.entries(ledger).map(([route, entry]) => [
        route === '/' ? social.site : `${social.site}${route}`,
        entry.lastModified,
      ]),
    );
    const entries = sitemap();
    expect(entries.map((entry) => [entry.url, entry.lastModified])).toEqual(
      entries.map((entry) => [entry.url, dates[entry.url]]),
    );
    expect(entries.filter((entry) => entry.lastModified === undefined)).toEqual([]);
  });

  it('states the same dates whatever the clock says, so a request or a build is no signal', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
      const early = sitemap().map((entry) => entry.lastModified);
      vi.setSystemTime(new Date('2031-06-06T00:00:00Z'));
      const late = sitemap().map((entry) => entry.lastModified);
      expect(late).toEqual(early);
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes each date as a calendar day crawlers parse as W3C datetime', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const bad = sitemap().filter(
      (entry) => !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.lastModified)),
    );
    expect(bad.map((entry) => entry.url)).toEqual([]);
  });
});
