import { describe, expect, it, vi } from 'vitest';
import sitemap from '@/app/sitemap';
import { HREFLANG_X_DEFAULT } from '@/content/site-locale';

vi.mock('next/font/local', () => ({
  default: () => ({ variable: '--font-mock', className: 'mock' }),
}));

describe('metadata every page inherits', () => {
  it('names no canonical, so a route without its own metadata cannot claim the home page', async () => {
    const { rootMetadata } = await import('@/app/_composition/RootShell');
    expect(rootMetadata.alternates).toBeUndefined();
  });
});

describe('sitemap hreflang', () => {
  const entries = sitemap().filter((entry) => entry.alternates?.languages);
  const languagesOf = (url: string) =>
    Object.values(entries.find((entry) => entry.url === url)?.alternates?.languages ?? {});

  it('lists locale pairs, so the check below is not hollow', () => {
    expect(entries.length).toBeGreaterThanOrEqual(8);
  });

  it.each(entries.map((entry) => [entry.url, entry]))(
    '%s lists itself, sets x-default and is listed back by every alternate',
    (url, entry) => {
      const languages = entry.alternates?.languages ?? {};
      expect(Object.values(languages)).toContain(url);
      expect(Object.keys(languages)).toContain(HREFLANG_X_DEFAULT);
      for (const target of Object.values(languages)) {
        expect(languagesOf(String(target)), `${target} lists ${url}`).toContain(url);
      }
    },
  );
});
