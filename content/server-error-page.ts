import { CV_PDF_PATH } from './errors.constants';
import type { ErrorsContent } from './errors.schema';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale-core';

export type ServerErrorPageCopy = Pick<
  ErrorsContent['serverError'],
  'code' | 'codeLabel' | 'metaTitle' | 'title' | 'sentence' | 'warning' | 'mailLabel' | 'refLabel'
>;

const serverErrorPageFor = (locale: SiteLocale): ServerErrorPageCopy => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    code: '500',
    codeLabel: pt ? 'Erro 500' : 'Error 500',
    metaTitle: '500 · erikunha.dev',
    title: pt ? 'Esta página quebrou' : 'This page broke',
    sentence: [
      { label: pt ? 'Tente de novo' : 'Try again', mark: ',', gap: ' ' },
      {
        label: pt ? 'abra meu CV em PDF' : 'open my CV as a PDF',
        href: CV_PDF_PATH[locale],
        gap: pt ? ' ou ' : ' or ',
        breakAfter: true,
      },
      { label: pt ? 'vá para o início' : 'go home', href: localizedPath(locale, '/'), mark: '.' },
    ],
    warning: pt ? 'O texto não enviado pode ter se perdido.' : 'Text you had not sent may be gone.',
    mailLabel: pt ? 'Continua quebrado? Escreva para mim:' : 'Still broken? Email me:',
    refLabel: pt ? 'Inclua este id:' : 'Add this id:',
  };
};

export const serverErrorPage: Record<SiteLocale, ServerErrorPageCopy> = {
  [SITE_LOCALE.en]: serverErrorPageFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: serverErrorPageFor(SITE_LOCALE.pt),
};
