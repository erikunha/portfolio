import { SITE_LOCALE } from '@/content/site-locale';
import { NotFoundPage } from '@/features/errors/ui/ErrorPages/NotFoundPage';
import { notFoundMetadata } from '@/features/errors/ui/ErrorPages/not-found-metadata';

const locale = SITE_LOCALE.pt;

export const metadata = notFoundMetadata(locale);

export default function PtNotFound() {
  return <NotFoundPage locale={locale} />;
}
