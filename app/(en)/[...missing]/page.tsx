import { SiteNotFound } from '@/app/_composition/SiteNotFound';
import { SITE_LOCALE } from '@/content/site-locale';
import { MissingRoute } from '@/features/errors/ui/ErrorPages/MissingRoute';
import { notFoundMetadata } from '@/features/errors/ui/ErrorPages/not-found-metadata';

export const metadata = notFoundMetadata(SITE_LOCALE.en);

export default function EnMissingRoute() {
  return <MissingRoute fallback={<SiteNotFound locale={SITE_LOCALE.en} />} />;
}
