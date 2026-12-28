import { SITE_LOCALE, type SiteLocale } from './site-locale';

const ENGLISH_ONLY_PATH = '/design-system';

export const hrefLangOf = (locale: SiteLocale, href: string): 'en' | undefined =>
  locale === SITE_LOCALE.pt && href === ENGLISH_ONLY_PATH ? 'en' : undefined;
