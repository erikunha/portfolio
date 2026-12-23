import { SiteNotFound } from '@/app/_composition/SiteNotFound';
import { SITE_LOCALE } from '@/content/site-locale';
import { notFoundMetadata } from '@/features/errors/ui/ErrorPages/not-found-metadata';

const locale = SITE_LOCALE.en;

export const metadata = notFoundMetadata(locale);

export default function EnNotFound() {
  return <SiteNotFound locale={locale} />;
}
