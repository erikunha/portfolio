import type { Metadata } from 'next';
import { ogImage, SITE_NAME } from '@/content/seo';
import { localeAlternates, SITE_OG_LOCALE, type SiteLocale } from '@/content/site-locale';
import { social } from '@/content/social';

export type HreflangInput = {
  path: string;
  defaultLocale?: SiteLocale;
};

export type PageMetadataInput = {
  title: string;
  description: string;
  canonical: string;
  ogLocale: string;
  ogType?: 'website' | 'profile';
  hreflang?: HreflangInput;
};

export function absoluteUrl(path: string): string {
  return `${social.site}${path}`;
}

export function absoluteLanguages(
  { path, defaultLocale }: HreflangInput,
  toUrl: (languagePath: string) => string = absoluteUrl,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(localeAlternates(path, defaultLocale).languages).map(([lang, langPath]) => [
      lang,
      toUrl(langPath),
    ]),
  );
}

// Lives here, not in the root layout: root metadata also reaches not-found
// pages, where Next adds noindex and a second index tag would contradict it.
export const INDEXABLE_ROBOTS: NonNullable<Metadata['robots']> = {
  index: true,
  follow: true,
  googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
};

const alternateOgLocales = (ogLocale: string): string[] =>
  Object.values(SITE_OG_LOCALE).filter((locale) => locale !== ogLocale);

export function buildPageMetadata({
  title,
  description,
  canonical,
  ogLocale,
  ogType = 'website',
  hreflang,
}: PageMetadataInput): Metadata {
  return {
    title,
    description,
    robots: INDEXABLE_ROBOTS,
    alternates: hreflang ? { canonical, languages: absoluteLanguages(hreflang) } : { canonical },
    openGraph: {
      type: ogType,
      locale: ogLocale,
      ...(hreflang ? { alternateLocale: alternateOgLocales(ogLocale) } : {}),
      url: canonical,
      title,
      description,
      siteName: SITE_NAME,
      images: [ogImage(title)],
    },
    twitter: { card: 'summary_large_image', title, description, images: [ogImage(title)] },
  };
}
