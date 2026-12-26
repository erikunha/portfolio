import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const reloadLossNotice: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'What you typed and the answers on screen will not be kept.',
  [SITE_LOCALE.pt]: 'O que foi digitado e as respostas na tela não serão mantidos.',
};
