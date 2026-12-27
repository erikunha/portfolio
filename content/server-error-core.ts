import { SITE_LOCALE, type SiteLocale } from './site-locale-core';

export const serverErrorCore: Record<SiteLocale, { message: string }> = {
  [SITE_LOCALE.en]: { message: 'Something broke on our side. Try again in a minute.' },
  [SITE_LOCALE.pt]: { message: 'Algo quebrou do nosso lado. Tente de novo em um minuto.' },
};
