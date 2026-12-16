import type { Metadata } from 'next';
import { SiteHome } from '@/app/_composition/SiteHome';
import { localizedPageMetadata } from '@/app/_lib/locale-metadata';
import { profilePresentation } from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';

export const ensureStatic = 'navigation';

const locale = SITE_LOCALE.pt;

export const metadata: Metadata = localizedPageMetadata({
  locale,
  path: '/',
  title: profilePresentation[locale].pageTitle,
  description: profilePresentation[locale].metaDescription,
});

export default function PtHome() {
  return <SiteHome locale={locale} />;
}
