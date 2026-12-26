import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROFILE_TITLE, PROFILE_TITLE_PT } from '@/content/profile-title';
import { readingViews } from '@/content/reading-views';
import { SITE_LOCALE } from '@/content/site-locale';

const UTF16_BYTE_ORDER_MARK = 'FEFF';

const decodeTitle = (pdf: string): string | undefined => {
  const hex = pdf.match(/\/Title<([0-9A-F]+)>/)?.[1];
  if (!hex?.startsWith(UTF16_BYTE_ORDER_MARK)) return undefined;
  return Buffer.from(hex.slice(UTF16_BYTE_ORDER_MARK.length), 'hex').swap16().toString('utf16le');
};

const readPublicPdf = (href: string): string =>
  readFileSync(join(process.cwd(), 'public', href), 'latin1');

describe('the downloadable resumes', () => {
  it.each([
    {
      locale: SITE_LOCALE.en,
      title: `Erik Cunha, ${PROFILE_TITLE}, resume`,
      language: 'en-US',
    },
    {
      locale: SITE_LOCALE.pt,
      title: `Erik Cunha, ${PROFILE_TITLE_PT}, currículo`,
      language: 'pt-BR',
    },
  ])('names the $locale file and declares $language', ({ locale, title, language }) => {
    const pdf = readPublicPdf(readingViews[locale].cv.pdf.href);
    expect(decodeTitle(pdf)).toBe(title);
    expect(pdf).toContain('/DisplayDocTitle true');
    expect(pdf.match(/\/Lang\(([^)]+)\)/)?.[1]).toBe(language);
  });
});
