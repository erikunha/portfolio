import { describe, expect, it } from 'vitest';
import { askCostRange, askEvalScored, LATEST_CI_EVAL_RUN } from './ask-eval-runs';
import { cvCopy } from './cv-copy';
import { experienceDetail } from './experience-detail';
import { gitLog } from './git-log';
import { YEARS_OF_EXPERIENCE } from './profile';
import { projects } from './projects';
import { SITE_LOCALE, SITE_LOCALES } from './site-locale';

const MAX_SUMMARY_WORDS = 150;
const MAX_BULLET_WORDS = 34;
const MAX_BULLETS = 6;
const FIGURE = /\d+(?:[.,]\d+)*/g;

const wordsIn = (text: string) => text.split(/\s+/).length;
const figuresIn = (text: string) => text.match(FIGURE) ?? [];

describe.each(SITE_LOCALES)('CV copy (%s)', (locale) => {
  const copy = cvCopy[locale];

  it('covers every career entry and nothing else', () => {
    expect(Object.keys(copy.jobs)).toEqual(gitLog[locale].map((entry) => entry.branch));
  });

  it.each(Object.entries(copy.jobs))(
    '%s states only figures its full record states',
    (key, job) => {
      const detail = experienceDetail[locale][key];
      const record = new Set(
        figuresIn([detail?.context ?? '', ...(detail?.highlights ?? [])].join(' ')),
      );
      const unsupported = figuresIn([job.context ?? '', ...job.bullets].join(' ')).filter(
        (figure) => !record.has(figure),
      );
      expect(unsupported, 'a CV figure has no source in content/experience-detail.ts').toEqual([]);
    },
  );

  it('opens with one paragraph no longer than the resume summary', () => {
    expect(wordsIn(copy.summary)).toBeLessThanOrEqual(MAX_SUMMARY_WORDS);
  });

  it('states only summary figures that a career record or a recorded eval run states', () => {
    const career = Object.values(experienceDetail[locale]).flatMap((entry) => [
      entry.context ?? '',
      ...entry.highlights,
    ]);
    const evals = [askCostRange(locale), askEvalScored(locale, LATEST_CI_EVAL_RUN)];
    const years = String(YEARS_OF_EXPERIENCE);
    const known = new Set(
      figuresIn([...career, ...evals, LATEST_CI_EVAL_RUN.date, years].join(' ')),
    );
    const figures = figuresIn(copy.summary);
    expect(figures.length).toBeGreaterThan(0);
    expect(figures.filter((figure) => !known.has(figure))).toEqual([]);
  });

  it('keeps each job to a few short bullets', () => {
    for (const [key, { bullets }] of Object.entries(copy.jobs)) {
      expect(bullets.length, key).toBeLessThanOrEqual(MAX_BULLETS);
      for (const bullet of bullets) {
        expect(wordsIn(bullet), bullet).toBeLessThanOrEqual(MAX_BULLET_WORDS);
      }
    }
  });

  it('names projects that exist in content/projects.ts', () => {
    const known = projects[locale].map((project) => project.name);
    for (const { project } of copy.projects) expect(known).toContain(project);
  });
});

it('gives both locales the same shape', () => {
  const shape = (locale: (typeof SITE_LOCALES)[number]) => ({
    bullets: Object.values(cvCopy[locale].jobs).map((job) => job.bullets.length),
    projects: cvCopy[locale].projects.map((entry) => entry.project),
    skills: cvCopy[locale].skills.map((group) => group.items.length),
  });
  expect(shape(SITE_LOCALE.pt)).toEqual(shape(SITE_LOCALE.en));
});
