import { SiteShell } from '@/app/_composition/SiteShell';
import type { SiteLocale } from '@/content/site-locale';
import { NotFoundPage } from '@/features/errors/ui/ErrorPages/NotFoundPage';

export function SiteNotFound({ locale }: { locale: SiteLocale }) {
  return (
    <SiteShell locale={locale}>
      <NotFoundPage locale={locale} />
    </SiteShell>
  );
}
