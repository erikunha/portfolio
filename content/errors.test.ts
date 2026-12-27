import { describe, expect, it } from 'vitest';
import { errorsContent } from './errors';
import type { ErrorSentencePart } from './errors.schema';
import { readingViews } from './reading-views';
import { serverErrorCore } from './server-error-core';
import { serverErrorContent } from './server-error-detail';
import { SITE_LOCALE, SITE_LOCALES } from './site-locale';

const read = (parts: readonly ErrorSentencePart[]) =>
  parts.map(({ label, mark = '', gap = '' }) => `${label}${mark}${gap}`).join('');

const hrefs = (parts: readonly ErrorSentencePart[]) =>
  parts.flatMap(({ href }) => (href ? [href] : []));

describe('404 copy', () => {
  it('titles the Portuguese 404 with the bare host, like the English one', () => {
    expect(errorsContent[SITE_LOCALE.pt].notFound.metaTitle).toBe('404 · erikunha.dev');
    expect(errorsContent[SITE_LOCALE.en].notFound.metaTitle).toBe('404 · erikunha.dev');
  });

  it.each([
    [
      SITE_LOCALE.en,
      'There is no page here',
      'Open my CV, see my projects, write to me or go home.',
      'You asked for:',
      ['/cv', '/#sec-projects', '/#sec-contact', '/'],
    ],
    [
      SITE_LOCALE.pt,
      'Não há página aqui',
      'Abra meu CV, veja meus projetos, escreva para mim ou vá para o início.',
      'Você pediu:',
      ['/pt/cv', '/pt#sec-projects', '/pt#sec-contact', '/pt'],
    ],
  ])('says the %s page is missing and links the way out', (locale, title, said, asked, links) => {
    const { notFound } = errorsContent[locale];
    expect(notFound.title).toBe(title);
    expect(read(notFound.sentence)).toBe(said);
    expect(notFound.askedLabel).toBe(asked);
    expect(hrefs(notFound.sentence)).toEqual(links);
  });
});

describe('500 copy', () => {
  it.each([
    [
      SITE_LOCALE.en,
      'This page broke',
      'Try again, open my CV as a PDF or go home.',
      'Text you had not sent may be gone.',
      'Still broken? Email me:',
      'Add this id:',
      'Copy id',
    ],
    [
      SITE_LOCALE.pt,
      'Esta página quebrou',
      'Tente de novo, abra meu CV em PDF ou vá para o início.',
      'O texto não enviado pode ter se perdido.',
      'Continua quebrado? Escreva para mim:',
      'Inclua este id:',
      'Copiar id',
    ],
  ])('reads as approved in %s', (locale, title, said, warning, mail, id, copy) => {
    const content = serverErrorContent[locale];
    expect([
      content.title,
      read(content.sentence),
      content.warning,
      content.mailLabel,
      content.refLabel,
      content.copyLabel,
    ]).toEqual([title, said, warning, mail, id, copy]);
  });

  it.each(SITE_LOCALES)(
    'offers the %s retry first, as the one way out without a link',
    (locale) => {
      const [first, ...others] = serverErrorContent[locale].sentence;

      expect(first?.href).toBeUndefined();
      expect(others.every(({ href }) => href)).toBe(true);
    },
  );

  it.each(SITE_LOCALES)('gives the shell the %s sentence without the page copy', (locale) => {
    expect(Object.keys(serverErrorCore[locale])).toEqual(['message']);
  });

  it.each(SITE_LOCALES)('links the CV file the %s CV page offers', (locale) => {
    expect(hrefs(serverErrorContent[locale].sentence)).toContain(readingViews[locale].cv.pdf.href);
  });
});
