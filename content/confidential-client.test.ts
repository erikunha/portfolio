import { describe, expect, it } from 'vitest';
import { gitLog } from '@/content/git-log';
import { CONFIDENTIAL_COMPANY, GitCommitSchema } from '@/content/schemas';
import { SITE_LOCALE } from '@/content/site-locale';
import { HIRING_PROFILE } from '@/lib/hiring-profile';

const LOCALES = [SITE_LOCALE.en, SITE_LOCALE.pt];

describe('a confidential employer', () => {
  it('is published by its work, with no line of business', () => {
    const published = HIRING_PROFILE.employers.filter(({ name }) => name === CONFIDENTIAL_COMPANY);
    expect(published).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(published[0]))).toEqual({
      name: CONFIDENTIAL_COMPANY,
      role: 'Senior Software Engineer',
      current: false,
      dates: 'Mar 2023 - Mar 2025',
    });
  });

  it.each(LOCALES)(
    'has no line of business in the %s career log, and every other one has',
    (locale) => {
      expect(
        gitLog[locale].filter(({ domain }) => domain === undefined).map(({ company }) => company),
      ).toEqual([CONFIDENTIAL_COMPANY]);
    },
  );

  it('is refused with a line of business, and so is a named employer without one', () => {
    const [named] = gitLog[SITE_LOCALE.en];
    const confidential = gitLog[SITE_LOCALE.en].find(
      ({ company }) => company === CONFIDENTIAL_COMPANY,
    );
    expect(GitCommitSchema.safeParse(named).success).toBe(true);
    expect(GitCommitSchema.safeParse(confidential).success).toBe(true);
    expect(GitCommitSchema.safeParse({ ...confidential, domain: 'retail' }).success).toBe(false);
    expect(GitCommitSchema.safeParse({ ...named, domain: undefined }).success).toBe(false);
  });
});
