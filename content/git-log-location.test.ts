import { describe, expect, it } from 'vitest';
import { careerEntries, gitLog, WORK_MODE_LABELS } from './git-log';
import { GitCommitSchema } from './schemas';
import { SITE_LOCALE } from './site-locale';

const EN = SITE_LOCALE.en;
const PT = SITE_LOCALE.pt;

const CONFIRMED = [
  ['career/raylu', 'New York, US', 'Nova York, EUA', 'remote'],
  ['career/betsson', 'Malta', 'Malta', 'hybrid'],
  ['career/confidential', 'Canada', 'Canadá', 'remote'],
  ['career/grupo-sbf', 'São Paulo, Brazil', 'São Paulo, Brasil', 'remote'],
  ['career/encora', 'Campinas, Brazil', 'Campinas, Brasil', 'remote'],
  ['career/zup-itau', 'Campinas, Brazil', 'Campinas, Brasil', 'remote'],
  ['career/venturus', 'Campinas, Brazil', 'Campinas, Brasil', 'on-site'],
  ['career/mb-labs', 'Campinas, Brazil', 'Campinas, Brasil', 'on-site'],
] as const;

describe('career work mode', () => {
  it('requires a work mode on every entry, so a future entry cannot omit it', () => {
    const entry = gitLog[EN][0];
    if (!entry) throw new Error('the English log has no entry');
    expect(GitCommitSchema.safeParse(entry).success).toBe(true);
    const { workMode: _omitted, ...withoutMode } = entry;
    expect(GitCommitSchema.safeParse(withoutMode).success).toBe(false);
    expect(GitCommitSchema.safeParse({ ...entry, workMode: null }).success).toBe(false);
    expect(GitCommitSchema.safeParse({ ...entry, workMode: 'office' }).success).toBe(false);
    for (const mode of ['remote', 'hybrid', 'on-site']) {
      expect(GitCommitSchema.safeParse({ ...entry, workMode: mode }).success).toBe(true);
    }
  });

  it('holds the owner-confirmed location and mode of every entry in both languages', () => {
    for (const [branch, place, lugar, mode] of CONFIRMED) {
      const en = gitLog[EN].find((entry) => entry.branch === branch);
      const pt = gitLog[PT].find((entry) => entry.branch === branch);
      expect([en?.location, en?.workMode], branch).toEqual([place, mode]);
      expect([pt?.location, pt?.workMode], branch).toEqual([lugar, mode]);
    }
    expect(gitLog[EN]).toHaveLength(CONFIRMED.length);
  });

  it('names the three modes in English and Portuguese', () => {
    expect(WORK_MODE_LABELS[EN]).toEqual({
      remote: 'remote',
      hybrid: 'hybrid',
      'on-site': 'on-site',
    });
    expect(WORK_MODE_LABELS[PT]).toEqual({
      remote: 'remoto',
      hybrid: 'híbrido',
      'on-site': 'presencial',
    });
  });

  it('gives every display entry a mode label with no parentheses', () => {
    for (const locale of [EN, PT]) {
      for (const entry of careerEntries(locale)) {
        expect(entry.displayMode).toBe(WORK_MODE_LABELS[locale][entry.workMode]);
        expect(entry.displayPlace).not.toMatch(/[()]/);
      }
    }
  });
});
