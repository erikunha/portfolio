import type { ErrorsContent } from './errors.schema';
import { errorsClientContent } from './errors-client';
import { READING_PATHS } from './reading-paths';
import { localizedSectionLabel, SECTION_ID, sectionPath } from './section-registry';
import { serverErrorContent } from './server-error-detail';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';

const errorsContentFor = (locale: SiteLocale): ErrorsContent => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    ...errorsClientContent[locale],
    serverError: serverErrorContent[locale],
    notFound: {
      metaTitle: '404 · erikunha.dev',
      code: '404',
      codeLabel: pt ? 'Erro 404' : 'Error 404',
      title: pt ? 'Não há página aqui' : 'There is no page here',
      sentence: [
        {
          label: pt ? 'Abra meu CV' : 'Open my CV',
          href: localizedPath(locale, READING_PATHS.cv),
          mark: ',',
          gap: ' ',
        },
        {
          label: pt ? 'veja meus projetos' : 'see my projects',
          href: sectionPath(locale, SECTION_ID.projects),
          mark: ',',
          gap: ' ',
          breakAfter: true,
        },
        {
          label: pt ? 'escreva para mim' : 'write to me',
          href: sectionPath(locale, SECTION_ID.contact),
          gap: pt ? ' ou ' : ' or ',
        },
        {
          label: pt ? 'vá para o início' : 'go home',
          href: localizedPath(locale, '/'),
          mark: '.',
        },
      ],
      askedLabel: pt ? 'Você pediu:' : 'You asked for:',
      askedFallback: pt
        ? 'Esse endereço não é uma página daqui.'
        : 'That address is not a page here.',
      pathFallback: pt ? '<endereço pedido>' : '<requested address>',
    },
    noscript: {
      text: pt
        ? 'Este site funciona melhor com JavaScript. O conteúdo abaixo está completo; o shell e o formulário de contato precisam dele.'
        : 'This site works best with JavaScript. Content below is complete; the shell and the contact form need it.',
      contact: {
        label: localizedSectionLabel(locale, SECTION_ID.contact),
        href: sectionPath(locale, SECTION_ID.contact),
      },
    },
  };
};

export const errorsContent: Record<SiteLocale, ErrorsContent> = {
  [SITE_LOCALE.en]: errorsContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: errorsContentFor(SITE_LOCALE.pt),
};
