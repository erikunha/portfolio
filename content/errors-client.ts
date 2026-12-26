import type { ErrorsClientContent } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const reloadLossNotice: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'What you typed and the answers on screen will not be kept.',
  [SITE_LOCALE.pt]: 'O que foi digitado e as respostas na tela não serão mantidos.',
};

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
