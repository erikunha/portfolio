import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const retryAction: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: '[ RETRY ]',
  [SITE_LOCALE.pt]: '[ TENTAR DE NOVO ]',
};
