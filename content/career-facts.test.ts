import { describe, expect, it } from 'vitest';
import { aboutContent } from './about';
import { education } from './education';
import { experienceDetail } from './experience-detail';
import { gitLog } from './git-log';
import { profile } from './profile';
import { personSchema } from './seo';
import { SITE_LOCALE } from './site-locale';

const startYear = (date: string) => Number(/\d{4}/.exec(date)?.[0]);

describe('career facts the ask prompt and structured data rely on', () => {
  it.each(Object.values(SITE_LOCALE))(
    'lists the %s git log newest first, current employer on top',
    (locale) => {
      const entries = gitLog[locale];
      expect(entries[0]?.company).toBe(profile.currentEmployer.name);
      const years = entries.map((entry) => startYear(entry.date));
      expect(years).toEqual([...years].sort((a, b) => b - a));
    },
  );

  it('names as alma mater only the schools whose programme is finished', () => {
    const inProgress = new Set(
      education[SITE_LOCALE.en]
        .filter((entry) => entry.expectedCompletion)
        .map((entry) => entry.institution),
    );
    const alumniOf = personSchema.alumniOf.map((school) => school.name);
    expect(alumniOf.filter((name) => inProgress.has(name))).toEqual([]);
  });
});

describe('the About intro states results that a career highlight also states', () => {
  const RESULTS: Record<keyof typeof aboutContent, readonly string[]> = {
    en: ['40M+', '15+ regulated jurisdictions', '50+', '$500B+'],
    pt: ['40M', 'mais de 15 jurisdições reguladas', 'mais de 50', '500'],
  };

  it.each(Object.values(SITE_LOCALE))('backs every %s figure', (locale) => {
    const { intro } = aboutContent[locale].whoami;
    const career = JSON.stringify(experienceDetail[locale]);
    for (const figure of RESULTS[locale]) {
      expect(intro, `the ${locale} intro lost ${figure}`).toContain(figure);
      expect(career, `no ${locale} career highlight states ${figure}`).toContain(figure);
    }
  });
});
