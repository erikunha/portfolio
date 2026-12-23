import { expect, it } from 'vitest';
import { SITE_LOCALE, SITE_LOCALES } from './site-locale';

it('lists every locale the site declares, so a new one cannot fall back to English unseen', () => {
  expect(SITE_LOCALES).toEqual(Object.values(SITE_LOCALE));
});
