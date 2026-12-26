import type { MetadataRoute } from 'next';
import { absoluteLanguages, absoluteUrl, type HreflangInput } from '@/app/_lib/build-metadata';
import { LINKS_HREFLANG } from '@/app/_lib/links-metadata';
import { DS_ROUTES } from '@/app/(en)/design-system/_components/ds-nav';
import { social } from '@/content/social';
import { lastModifiedOf } from '@/lib/discovery/route-last-modified';

const PRIVACY_ROUTES = ['/privacy', '/pt/privacy'];
const PRIVACY_PRIORITY = 0.3;

function sitemapUrl(path: string): string {
  return path === '/' ? social.site : absoluteUrl(path);
}

function languageLinks(input: HreflangInput): Record<string, string> {
  return absoluteLanguages(input, sitemapUrl);
}

function privacyEntries(): MetadataRoute.Sitemap {
  const alternates = { languages: languageLinks({ path: '/privacy' }) };
  return PRIVACY_ROUTES.map((route) => ({
    url: sitemapUrl(route),
    lastModified: lastModifiedOf(route),
    changeFrequency: 'yearly',
    priority: PRIVACY_PRIORITY,
    alternates,
  }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const base = social.site;
  const linksLanguages = languageLinks(LINKS_HREFLANG);
  return [
    {
      url: base,
      lastModified: lastModifiedOf('/'),
      changeFrequency: 'monthly',
      priority: 1,
      alternates: { languages: languageLinks({ path: '/' }) },
    },
    {
      url: `${base}/pt`,
      lastModified: lastModifiedOf('/pt'),
      changeFrequency: 'monthly',
      priority: 1,
      alternates: { languages: languageLinks({ path: '/' }) },
    },
    {
      url: `${base}/cv`,
      lastModified: lastModifiedOf('/cv'),
      changeFrequency: 'monthly',
      priority: 0.9,
      alternates: { languages: languageLinks({ path: '/cv' }) },
    },
    {
      url: `${base}/pt/cv`,
      lastModified: lastModifiedOf('/pt/cv'),
      changeFrequency: 'monthly',
      priority: 0.9,
      alternates: { languages: languageLinks({ path: '/cv' }) },
    },
    {
      url: `${base}/summary`,
      lastModified: lastModifiedOf('/summary'),
      changeFrequency: 'monthly',
      priority: 0.8,
      alternates: { languages: languageLinks({ path: '/summary' }) },
    },
    {
      url: `${base}/pt/summary`,
      lastModified: lastModifiedOf('/pt/summary'),
      changeFrequency: 'monthly',
      priority: 0.8,
      alternates: { languages: languageLinks({ path: '/summary' }) },
    },
    ...privacyEntries(),
    {
      url: `${base}/links`,
      lastModified: lastModifiedOf('/links'),
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: { languages: linksLanguages },
    },
    {
      url: `${base}/links/en`,
      lastModified: lastModifiedOf('/links/en'),
      changeFrequency: 'weekly',
      priority: 0.7,
      alternates: { languages: linksLanguages },
    },
    ...DS_ROUTES.map((route) => ({
      url: `${base}${route}`,
      lastModified: lastModifiedOf(route),
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    })),
  ];
}
