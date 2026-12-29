import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatMonth,
  formatMonthYear,
  fullDay,
  githubCity,
  githubPullsUrl,
  monthAndYear,
} from './github-city';
import { SITE_LOCALE } from './site-locale';

afterEach(() => vi.unstubAllEnvs());

describe('github city dates', () => {
  it('keeps the written day and month west of UTC', () => {
    vi.stubEnv('TZ', 'America/Sao_Paulo');
    expect(fullDay(SITE_LOCALE.en, '2026-12-26')).toBe('December 26, 2026');
    expect(fullDay(SITE_LOCALE.pt, '2026-12-26')).toBe('26 de dezembro de 2026');
    expect(monthAndYear(SITE_LOCALE.en, '2025-12-28')).toBe('Dec / 2025');
    expect(monthAndYear(SITE_LOCALE.pt, '2025-12-28')).toBe('Dez / 2025');
    expect(monthAndYear(SITE_LOCALE.pt, '2026-05-01')).toBe('Mai / 2026');
    expect(formatMonthYear(SITE_LOCALE.en, '2027-01')).toBe('January 2027');
    expect(formatMonthYear(SITE_LOCALE.pt, '2026-05')).toBe('maio de 2026');
    expect(formatMonth(SITE_LOCALE.en, '2026-05')).toBe('May');
    expect(formatMonth(SITE_LOCALE.en, '2027-01')).toBe('Jan');
  });

  it('notes the day a cut month starts or ends on, in each language', () => {
    expect([githubCity.en.from('2026-06-27'), githubCity.en.to('2026-12-09')]).toEqual([
      'from 27',
      'to 9',
    ]);
    expect([githubCity.pt.from('2026-06-27'), githubCity.pt.to('2026-12-09')]).toEqual([
      'desde 27',
      'até 9',
    ]);
  });

  it('links the pull requests merged in the window shown', () => {
    expect(githubPullsUrl('2026-06-27', '2026-12-27')).toBe(
      'https://github.com/search?q=author:erikunha+is:pr+is:merged+is:public+merged:2026-06-27..2026-12-27&type=pullrequests',
    );
  });
});
