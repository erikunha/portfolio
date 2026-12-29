import type { Metadata } from 'next';
import { SiteHome } from '@/app/_composition/SiteHome';
import { localizedPageMetadata } from '@/app/_lib/locale-metadata';
import { profilePresentation } from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';
import { cityEditions } from '@/features/home/github/server/city-source';

export const ensureStatic = 'navigation';

const locale = SITE_LOCALE.pt;

export const metadata: Metadata = localizedPageMetadata({
  locale,
  path: '/',
  title: profilePresentation[locale].pageTitle,
  description: profilePresentation[locale].metaDescription,
});

export default async function PtHome() {
  const [city] = await cityEditions();
  return <SiteHome locale={locale} city={city} />;
}
