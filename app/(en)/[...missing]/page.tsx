import { MissingRoute } from '@/components/ErrorPages/MissingRoute';
import { notFoundMetadata } from '@/components/ErrorPages/not-found-metadata';
import { SITE_LOCALE } from '@/content/site-locale';

export const metadata = notFoundMetadata(SITE_LOCALE.en);

export default function EnMissingRoute() {
  return <MissingRoute locale={SITE_LOCALE.en} />;
}
