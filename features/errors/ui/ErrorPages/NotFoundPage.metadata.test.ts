import { describe, expect, it } from 'vitest';
import { metadata as enNotFound } from '@/app/(en)/[...missing]/not-found';
import { metadata as enPage } from '@/app/(en)/[...missing]/page';
import { metadata as ptNotFound } from '@/app/(pt)/pt/[...missing]/not-found';
import { metadata as ptPage } from '@/app/(pt)/pt/[...missing]/page';
import { errorsContent } from '@/content/errors';
import { SITE_LOCALE } from '@/content/site-locale';

describe('unknown address metadata', () => {
  it.each([
    [SITE_LOCALE.en, enPage, enNotFound],
    [SITE_LOCALE.pt, ptPage, ptNotFound],
  ])(
    '%s: the catch-all page and the not-found boundary both carry the 404 title and no canonical',
    (locale, page, boundary) => {
      const expected = {
        title: errorsContent[locale].notFound.metaTitle,
        alternates: { canonical: null },
      };
      expect(page).toEqual(expected);
      expect(boundary).toEqual(expected);
    },
  );
});
