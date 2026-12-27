import type { ErrorsContent } from './errors.schema';
import { serverErrorPage } from './server-error-page';
import { SITE_LOCALE, type SiteLocale } from './site-locale-core';

const serverErrorContentFor = (locale: SiteLocale): ErrorsContent['serverError'] => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    ...serverErrorPage[locale],
    copyLabel: pt ? 'Copiar id' : 'Copy id',
    copiedAnnouncement: pt ? 'Id de referência copiado' : 'Reference id copied',
  };
};

export const serverErrorContent: Record<SiteLocale, ErrorsContent['serverError']> = {
  [SITE_LOCALE.en]: serverErrorContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: serverErrorContentFor(SITE_LOCALE.pt),
};
