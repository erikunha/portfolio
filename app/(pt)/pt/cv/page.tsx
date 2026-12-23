import '@/app/css/reading.css';
import type { Metadata } from 'next';
import { SiteShell } from '@/app/_composition/SiteShell';
import { localizedPageMetadata } from '@/app/_lib/locale-metadata';
import { readingViews } from '@/content/reading-views';
import { SITE_LOCALE } from '@/content/site-locale';
import { CvPage } from '@/features/reading/ui/CvPage';

const locale = SITE_LOCALE.pt;
const { cv } = readingViews[locale];

export const metadata: Metadata = localizedPageMetadata({
  locale,
  path: '/cv',
  title: cv.title,
  description: cv.description,
  ogType: 'profile',
});

export const ensureStatic = 'navigation';

export default function PtCvRoute() {
  return (
    <SiteShell locale={locale} route={cv.path}>
      <CvPage locale={locale} />
    </SiteShell>
  );
}
