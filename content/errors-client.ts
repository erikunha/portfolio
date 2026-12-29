import type { ErrorsClientContent } from './errors.schema';
import { reloadLossNotice } from './reload-loss-notice';
import { retryAction } from './retry-action';

import { SITE_LOCALE, type SiteLocale } from './site-locale';

export { reloadLossNotice };

export type IslandName = keyof ErrorsClientContent['notLoaded'];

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
    retryLabel: retryAction[locale],
    readyAnnouncement: pt ? 'esta parte está pronta' : 'this part is ready',
    waitingForNetwork: pt
      ? 'aguardando conexão · o que foi digitado continua aqui'
      : 'waiting for a connection · what you typed stays here',
    stillLoading: {
      terminal: pt
        ? 'terminal carregando · seu comando roda em seguida'
        : 'loading the terminal · your command runs next',
      form: pt
        ? 'carregando o formulário para enviar'
        : 'loading the form · your message goes next',
    },
    typedKept: pt ? 'o que foi digitado continua aqui' : 'what you typed is still here',
    notLoaded: {
      terminal: pt ? 'o terminal não carregou' : 'the terminal did not load',
      form: pt ? 'o formulário não carregou' : 'the form did not load',
    },
  };
};

export const errorsClientContent: Record<SiteLocale, ErrorsClientContent> = {
  [SITE_LOCALE.en]: errorsClientContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: errorsClientContentFor(SITE_LOCALE.pt),
};
