import '@/app/css/reading.css';
import type { Metadata } from 'next';
import { SiteShell } from '@/app/_composition/SiteShell';
import { localizedPageMetadata } from '@/app/_lib/locale-metadata';
import { readingViews } from '@/content/reading-views';
import { SITE_LOCALE } from '@/content/site-locale';
import { SummaryPage } from '@/features/reading/ui/SummaryPage';

const locale = SITE_LOCALE.pt;
const { summary } = readingViews[locale];

export const metadata: Metadata = localizedPageMetadata({
  locale,
  path: '/summary',
  title: summary.title,
  description: summary.description,
});

export const ensureStatic = 'navigation';

export default function PtSummaryRoute() {
  return (
    <SiteShell locale={locale} route={summary.path}>
      <SummaryPage locale={locale} />
    </SiteShell>
  );
}
