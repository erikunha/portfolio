import type { Metadata } from 'next';
import { errorsContent } from '@/content/errors';
import type { SiteLocale } from '@/content/site-locale';

export function notFoundMetadata(locale: SiteLocale): Metadata {
  return {
    title: errorsContent[locale].notFound.metaTitle,
    alternates: { canonical: null },
  };
}
