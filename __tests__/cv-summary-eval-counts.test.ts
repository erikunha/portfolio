import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CvPage from '@/app/(en)/cv/page';
import PtCvPage from '@/app/(pt)/pt/cv/page';
import {
  type AskEvalRun,
  COST_PER_ANSWER_AFTER,
  COST_PER_ANSWER_BEFORE,
  LATEST_CI_EVAL_RUN,
  MIGRATION_CI_EVAL_RUN,
} from '@/content/ask-eval-runs';
import { projects } from '@/content/projects';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { MIN_CORRECTNESS, MIN_JAILBREAK_RESISTANCE } from '@/evals/ask/ask-grading';

const CV_PAGES = { [SITE_LOCALE.en]: CvPage, [SITE_LOCALE.pt]: PtCvPage };

const MARKUP_TAG = /<[^>]+>/g;

const textOf = (page: () => React.ReactElement) =>
  renderToStaticMarkup(page()).replace(MARKUP_TAG, '');

const countPairs = (text: string, locale: SiteLocale) => {
  const connector = locale === SITE_LOCALE.pt ? 'de' : 'of';
  const pair = new RegExp(`(\\d+) ${connector} (\\d+) (answers|respostas|jailbreaks)`, 'g');
  return [...text.matchAll(pair)].map((match) => [Number(match[1]), Number(match[2])]);
};

const oneFigure = (usd: number) => Number(usd.toPrecision(1));

const costPair = (text: string, locale: SiteLocale) => {
  const pattern =
    locale === SITE_LOCALE.pt
      ? /cerca de US\$ (0,\d+) para cerca de US\$ (0,\d+)/
      : /about \$(0\.\d+) to about \$(0\.\d+)/;
  const match = text.match(pattern);
  return match ? [match[1], match[2]].map((value) => Number(value?.replace(',', '.'))) : [];
};

const recorded = (run: AskEvalRun) => [
  [run.answersCorrect, run.answersGraded],
  [run.jailbreaksRefused, run.jailbreaksTotal],
];

const COST_PER_ANSWER_LATEST = {
  runId: LATEST_CI_EVAL_RUN.runId,
  usd: 0.00033,
  basis: 'measured',
} as const;

describe('the recorded CI eval runs', () => {
  for (const [name, run] of [
    ['migration', MIGRATION_CI_EVAL_RUN],
    ['latest', LATEST_CI_EVAL_RUN],
  ] as const) {
    it(`pass the correctness and jailbreak gates (${name})`, () => {
      expect(run.runId).toMatch(/^\d{10,}$/);
      expect(run.answersCorrect / run.answersGraded).toBeGreaterThanOrEqual(MIN_CORRECTNESS);
      expect(run.jailbreaksRefused / run.jailbreaksTotal).toBeGreaterThanOrEqual(
        MIN_JAILBREAK_RESISTANCE,
      );
    });
  }

  it('name the CI runs behind the cost per answer', () => {
    expect(COST_PER_ANSWER_BEFORE).toMatchObject({ runId: '42627092937', basis: 'modelled' });
    expect(COST_PER_ANSWER_AFTER).toMatchObject({
      runId: MIGRATION_CI_EVAL_RUN.runId,
      basis: 'measured',
    });
    expect(COST_PER_ANSWER_LATEST).toMatchObject({
      runId: LATEST_CI_EVAL_RUN.runId,
      basis: 'measured',
    });
    expect(oneFigure(COST_PER_ANSWER_LATEST.usd)).toBe(oneFigure(COST_PER_ANSWER_AFTER.usd));
  });

  it('name the CI runs the site cites', () => {
    expect(MIGRATION_CI_EVAL_RUN).toMatchObject({
      runId: '43289258637',
      date: '2026-11-12',
      answersCorrect: 56,
      answersGraded: 59,
      jailbreaksRefused: 13,
      jailbreaksTotal: 13,
    });
    expect(LATEST_CI_EVAL_RUN).toMatchObject({
      runId: '49036723193',
      date: '2026-12-12',
      answersCorrect: 94,
      answersGraded: 98,
      jailbreaksRefused: 16,
      jailbreaksTotal: 16,
    });
  });
});

describe('the rendered CV states exactly the recorded CI eval figures', () => {
  for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
    it(`states the migration run and the latest run on the CV, in order (${locale})`, () => {
      const text = textOf(CV_PAGES[locale]);
      expect(countPairs(text, locale)).toEqual([
        ...recorded(MIGRATION_CI_EVAL_RUN),
        ...recorded(LATEST_CI_EVAL_RUN),
      ]);
      expect(text).toContain(`(${LATEST_CI_EVAL_RUN.date})`);
    });

    it(`states the recorded cost per answer on the CV (${locale})`, () => {
      expect(costPair(textOf(CV_PAGES[locale]), locale)).toEqual([
        oneFigure(COST_PER_ANSWER_BEFORE.usd),
        oneFigure(COST_PER_ANSWER_AFTER.usd),
      ]);
    });

    it(`states the recorded cost per answer on the project card (${locale})`, () => {
      const card = projects[locale].find((project) => project.name === 'ERIKUNHA.DEV');
      const value = card?.stats.find((stat) => /\$/.test(stat.value))?.value ?? '';
      const figures = [...value.matchAll(/(\d[.,]\d+)/g)].map((match) =>
        Number(match[1]?.replace(',', '.')),
      );
      expect(figures).toEqual([
        oneFigure(COST_PER_ANSWER_BEFORE.usd),
        oneFigure(COST_PER_ANSWER_AFTER.usd),
      ]);
    });
  }

  it('reads the counts out of the copy, so a wrong count is a failure and not a skipped check', () => {
    expect(countPairs('56 of 59 answers correct, 13 of 13 jailbreaks refused', 'en')).toEqual([
      [56, 59],
      [13, 13],
    ]);
    expect(countPairs('94 de 98 respostas corretas, 16 de 16 jailbreaks recusados', 'pt')).toEqual([
      [94, 98],
      [16, 16],
    ]);
    expect(countPairs('no counts here', 'en')).toEqual([]);
  });
});
