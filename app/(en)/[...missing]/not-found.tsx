import { NotFoundPage } from '@/components/ErrorPages/NotFoundPage';
import { notFoundMetadata } from '@/components/ErrorPages/not-found-metadata';
import { SITE_LOCALE } from '@/content/site-locale';

const locale = SITE_LOCALE.en;

export const metadata = notFoundMetadata(locale);

export default function EnNotFound() {
  return <NotFoundPage locale={locale} />;
}
