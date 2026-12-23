import '@/app/css/reading.css';
import type { Metadata } from 'next';
import { SiteShell } from '@/app/_composition/SiteShell';
import { localizedPageMetadata } from '@/app/_lib/locale-metadata';
import { privacyContent } from '@/content/privacy';
import { localizedPath, SITE_LOCALE } from '@/content/site-locale';
import { PrivacyPage } from '@/features/reading/ui/PrivacyPage';

const PATH = '/privacy';
const locale = SITE_LOCALE.pt;
const { title, description } = privacyContent[locale];

export const metadata: Metadata = localizedPageMetadata({
  locale,
  path: PATH,
  title,
  description,
});

export const ensureStatic = 'navigation';

export default function PtPrivacyRoute() {
  return (
    <SiteShell locale={locale} route={localizedPath(locale, PATH)}>
      <PrivacyPage locale={locale} />
    </SiteShell>
  );
}
