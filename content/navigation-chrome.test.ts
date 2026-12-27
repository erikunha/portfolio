import { describe, expect, it } from 'vitest';
import { sectionStops, siteNavChrome } from './navigation';
import { offlineNotice } from './offline';
import { SECTION_REGISTRY, sectionPath } from './section-registry';
import { SITE_LOCALE } from './site-locale';

describe('siteNavChrome offline copy', () => {
  it.each(Object.values(SITE_LOCALE))(
    'carries only the %s offline notice, resolved on the server',
    (locale) => {
      expect(siteNavChrome(locale).offline).toEqual(offlineNotice[locale]);
    },
  );
});

describe('siteNavChrome section stops', () => {
  it.each(Object.values(SITE_LOCALE))('builds one %s stop per registry section', (locale) => {
    expect(siteNavChrome(locale).stops).toEqual(
      SECTION_REGISTRY.map(({ id, label }) => ({
        id,
        label: label[locale],
        href: sectionPath(locale, id),
        prominent: ['sec-contact', 'sec-projects', 'sec-git-log'].includes(id),
      })),
    );
  });

  it('keeps a section that declares itself not prominent at normal weight', () => {
    const declared = SECTION_REGISTRY.map((section) => ({ ...section, prominent: false }));

    expect(sectionStops(SITE_LOCALE.en, declared).filter(({ prominent }) => prominent)).toEqual([]);
  });

  it.each(Object.values(SITE_LOCALE))('points every %s section at a dock control', (locale) => {
    const { dockKeyBySection, navigation } = siteNavChrome(locale);
    const controls = navigation.dock.map(({ key }) => key);
    for (const { id, dock } of SECTION_REGISTRY) {
      expect(dockKeyBySection[id]).toBe(dock);
      expect(controls).toContain(dock);
    }
  });
});
