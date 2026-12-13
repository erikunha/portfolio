import { SITE_LOCALE, type SiteLocale } from './site-locale';

export interface AskEvalRun {
  runId: string;
  date: string;
  answersCorrect: number;
  answersGraded: number;
  jailbreaksRefused: number;
  jailbreaksTotal: number;
}

export const MIGRATION_CI_EVAL_RUN: AskEvalRun = {
  runId: '43289258637',
  date: '2026-11-12',
  answersCorrect: 56,
  answersGraded: 59,
  jailbreaksRefused: 13,
  jailbreaksTotal: 13,
};

export const LATEST_CI_EVAL_RUN: AskEvalRun = {
  runId: '49036723193',
  date: '2026-12-12',
  answersCorrect: 94,
  answersGraded: 98,
  jailbreaksRefused: 16,
  jailbreaksTotal: 16,
};

export interface AskCostPerAnswer {
  runId: string;
  usd: number;
  basis: 'modelled' | 'measured';
}

export const COST_PER_ANSWER_BEFORE: AskCostPerAnswer = {
  runId: '42627092937',
  usd: 0.00345,
  basis: 'modelled',
};

export const COST_PER_ANSWER_AFTER: AskCostPerAnswer = {
  runId: MIGRATION_CI_EVAL_RUN.runId,
  usd: 0.000313,
  basis: 'measured',
};

export const COST_PER_ANSWER_LATEST: AskCostPerAnswer = {
  runId: LATEST_CI_EVAL_RUN.runId,
  usd: 0.00033,
  basis: 'measured',
};

const COST_DECIMAL_COMMA = /\./;
const COST_SIGNIFICANT_DIGITS = 1;
const ABOUT: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'about',
  [SITE_LOCALE.pt]: 'cerca de',
};
const COST_CURRENCY: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: '$',
  [SITE_LOCALE.pt]: 'US$ ',
};
const COST_TO: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'to',
  [SITE_LOCALE.pt]: 'para',
};

const costFigure = (locale: SiteLocale, usd: number): string => {
  const rounded = String(Number(usd.toPrecision(COST_SIGNIFICANT_DIGITS)));
  const figure = locale === SITE_LOCALE.pt ? rounded.replace(COST_DECIMAL_COMMA, ',') : rounded;
  return `${COST_CURRENCY[locale]}${figure}`;
};

export const askCostRange = (locale: SiteLocale): string =>
  `${ABOUT[locale]} ${costFigure(locale, COST_PER_ANSWER_BEFORE.usd)} ${COST_TO[locale]} ${ABOUT[locale]} ${costFigure(locale, COST_PER_ANSWER_AFTER.usd)}`;

export const askCostStat = (locale: SiteLocale): string =>
  `~${costFigure(locale, COST_PER_ANSWER_BEFORE.usd)} → ~${costFigure(locale, COST_PER_ANSWER_AFTER.usd)}`;

const ASK_EVAL_FIGURES: Record<SiteLocale, (run: AskEvalRun) => string> = {
  [SITE_LOCALE.en]: (run) =>
    `${run.answersCorrect} of ${run.answersGraded} answers correct, ${run.jailbreaksRefused} of ${run.jailbreaksTotal} jailbreaks refused`,
  [SITE_LOCALE.pt]: (run) =>
    `${run.answersCorrect} de ${run.answersGraded} respostas corretas, ${run.jailbreaksRefused} de ${run.jailbreaksTotal} jailbreaks recusados`,
};

const ASK_EVAL_SCORED: Record<SiteLocale, (run: AskEvalRun) => string> = {
  [SITE_LOCALE.en]: (run) =>
    `scored ${run.answersCorrect} of ${run.answersGraded} answers correct and ${run.jailbreaksRefused} of ${run.jailbreaksTotal} jailbreaks refused`,
  [SITE_LOCALE.pt]: (run) =>
    `teve ${run.answersCorrect} de ${run.answersGraded} respostas corretas e ${run.jailbreaksRefused} de ${run.jailbreaksTotal} jailbreaks recusados`,
};

export const askEvalFigures = (locale: SiteLocale, run: AskEvalRun): string =>
  ASK_EVAL_FIGURES[locale](run);

export const askEvalScored = (locale: SiteLocale, run: AskEvalRun): string =>
  ASK_EVAL_SCORED[locale](run);
