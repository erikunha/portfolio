import { describe, expect, it } from 'vitest';

import sitemap from '@/app/sitemap';
import { social } from '@/content/social';
import nextConfig from '@/next.config';

const GUESSABLE: ReadonlyArray<readonly [string, string]> = [
  ['/resume', '/cv'],
  ['/projects', '/#sec-projects'],
  ['/contact', '/#sec-contact'],
  ['/pt/resume', '/pt/cv'],
  ['/pt/projects', '/pt#sec-projects'],
  ['/pt/contact', '/pt#sec-contact'],
];

const redirects = async () => (await nextConfig.redirects?.()) ?? [];

const sitemapPaths = (): string[] =>
  sitemap().map(({ url }) => (url === social.site ? '/' : url.slice(social.site.length)));

describe('next.config redirects for guessable addresses', () => {
  it.each(GUESSABLE)('sends %s to %s as a temporary redirect', async (source, destination) => {
    expect(await redirects()).toContainEqual({ source, destination, permanent: false });
  });

  it('lands every redirect on a page the sitemap lists', async () => {
    const landings = (await redirects()).map(({ destination }) => destination.split('#')[0]);
    expect(landings).toHaveLength(GUESSABLE.length);
    expect(sitemapPaths()).toEqual(expect.arrayContaining(landings));
  });

  it('keeps every redirected address out of the sitemap', async () => {
    const paths = sitemapPaths();
    const listed = (await redirects()).filter(({ source }) => paths.includes(source));
    expect(listed).toEqual([]);
  });
});
