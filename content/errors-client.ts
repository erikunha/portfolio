import type { ErrorsClientContent } from './errors.schema';
import { reloadLossNotice } from './reload-loss-notice';

import { SITE_LOCALE, type SiteLocale } from './site-locale';

export { reloadLossNotice };

const errorsClientContentFor = (locale: SiteLocale): ErrorsClientContent => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    componentUnavailable: pt ? 'componente indisponível' : 'component unavailable',
    componentExplanation: `${
      pt
        ? 'O resto da página segue funcionando. Recarregar costuma resolver.'
        : 'The rest of the page keeps working. Reloading usually fixes it.'
    } ${reloadLossNotice[locale]}`,
    reloadLabel: pt ? '[ RECARREGAR ]' : '[ RELOAD ]',
  };
};

export const errorsClientContent: Record<SiteLocale, ErrorsClientContent> = {
  [SITE_LOCALE.en]: errorsClientContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: errorsClientContentFor(SITE_LOCALE.pt),
};
