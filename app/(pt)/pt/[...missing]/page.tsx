import { MissingRoute } from '@/components/ErrorPages/MissingRoute';
import { notFoundMetadata } from '@/components/ErrorPages/not-found-metadata';
import { SITE_LOCALE } from '@/content/site-locale';

export const metadata = notFoundMetadata(SITE_LOCALE.pt);

export default function PtMissingRoute() {
  return <MissingRoute locale={SITE_LOCALE.pt} />;
}
