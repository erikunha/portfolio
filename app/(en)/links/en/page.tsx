import '@/app/css/links.css';
import { SiteShell } from '@/app/_composition/SiteShell';
import { linksPageMetadata } from '@/app/_lib/links-metadata';
import { LINKS_PATH } from '@/content/links.constants';
import { SITE_LOCALE } from '@/content/site-locale';
import { LinksPage } from '@/features/links/ui/LinksPage';

export const metadata = linksPageMetadata(SITE_LOCALE.en);

export const ensureStatic = 'navigation';

export default function LinksEnPage() {
  const locale = SITE_LOCALE.en;
  return (
    <SiteShell locale={locale} route={LINKS_PATH[locale]}>
      <LinksPage locale={locale} />
    </SiteShell>
  );
}
