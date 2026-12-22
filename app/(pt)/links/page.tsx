import '@/app/css/links.css';
import { SiteShell } from '@/app/_composition/SiteShell';
import { linksPageMetadata } from '@/app/_lib/links-metadata';
import { LINKS_PATH } from '@/content/links.constants';
import { SITE_LOCALE } from '@/content/site-locale';
import { LinksPage } from '@/features/links/ui/LinksPage';

export const metadata = linksPageMetadata(SITE_LOCALE.pt);

export const ensureStatic = 'navigation';

export default function LinksPtPage() {
  const locale = SITE_LOCALE.pt;
  return (
    <SiteShell locale={locale} route={LINKS_PATH[locale]}>
      <LinksPage locale={locale} />
    </SiteShell>
  );
}
