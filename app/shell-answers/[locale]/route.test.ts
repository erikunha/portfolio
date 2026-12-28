import { describe, expect, it } from 'vitest';
import { shellResponses } from '@/content/shell-commands';
import { SITE_LOCALE } from '@/content/site-locale';
import { GET, generateStaticParams } from './route';

const answer = (locale: string) =>
  GET(new Request('http://localhost'), { params: Promise.resolve({ locale }) });

describe('GET /shell-answers/[locale]', () => {
  it('is prerendered for each language of the site', () => {
    expect(generateStaticParams()).toEqual(
      Object.values(SITE_LOCALE).map((locale) => ({ locale })),
    );
  });

  it.each(Object.values(SITE_LOCALE))('serves the %s answers, out of search', async (locale) => {
    const response = await answer(locale);
    expect(await response.json()).toEqual(shellResponses[locale]);
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it.each(['fr', 'toString', 'constructor', '__proto__'])(
    'has no file for "%s", which is not a language of the site',
    async (name) => {
      expect((await answer(name)).status).toBe(404);
    },
  );
});
