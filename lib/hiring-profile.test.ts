import { afterEach, describe, expect, it, vi } from 'vitest';
import { education } from '@/content/education';
import { gitLog } from '@/content/git-log';
import { SITE_LOCALE } from '@/content/site-locale';

const load = async () => {
  vi.stubEnv('BUILD_DATE', '2026-03-04');
  return (await import('./hiring-profile')).HIRING_PROFILE;
};

describe('HIRING_PROFILE', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('marks as current exactly the jobs with no end month', async () => {
    const { employers } = await load();
    const history = gitLog[SITE_LOCALE.en];

    expect(employers.map((employer) => [employer.name, employer.current])).toEqual(
      history.map((entry) => [entry.company, entry.endMonth === null]),
    );
    expect(new Set(employers.map((employer) => employer.current))).toEqual(new Set([true, false]));
  });

  it('marks as in progress exactly the studies with an expected completion', async () => {
    const studies = (await load()).education;
    const history = education[SITE_LOCALE.en];

    expect(studies.map((study) => study.in_progress)).toEqual(
      history.map((entry) => entry.expectedCompletion !== null),
    );
    expect(history.some((entry) => entry.expectedCompletion === null)).toBe(true);
  });
});
