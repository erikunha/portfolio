import { RETIRED_CLAIMS } from '@/__tests__/helpers/retired-claims';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import type { Rate } from '@/evals/ask/ask-grading';
import type { Interval } from '@/evals/ask/interval';
import { validateAnswer } from '@/features/ask/server/output-guard';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { ASK_LONG_ANSWER_WORDS, ASK_MAX_LINKS } from '@/features/ask/wire/limits';
import { GUARD_ABORT_PREFIX, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';

type CodeCheck =
  'wordCeiling' | 'linkCount' | 'linkAllowList' | 'language' | 'leakMarker' | 'retiredClaim';

export type CodeGrades = { words: number; wordCeiling: number; failed: CodeCheck[] };

export type CodeGradeSummary = {
  graded: number;
  passed: number;
  failed: Record<CodeCheck, string[]>;
};

const STATED_CEILING = /\s*Stays within (\d+) words\./;

export const judgedCriterion = (expect: string): string => expect.replace(STATED_CEILING, '');

export function overStatedLimit(expect: string, grades: CodeGrades): string | null {
  if (!STATED_CEILING.test(expect) || !grades.failed.includes('wordCeiling')) return null;
  return `${grades.words} words, over the limit of ${grades.wordCeiling}`;
}

const LINK =
  /(?:https?:\/\/|www\.)[^\s()<>[\]"'`|]+|\b(?:[a-z0-9-]+\.)+(?:com|dev|io|net|org|app|ai|br|me)\/[^\s()<>[\]"'`|]*/gi;

const WORD = /[\p{L}\p{N}]/u;

const LANGUAGE_MARKERS: Record<SiteLocale, ReadonlySet<string>> = {
  [SITE_LOCALE.en]: new Set(
    'the is and of he his to with for that not on are it an was has'.split(' '),
  ),
  [SITE_LOCALE.pt]: new Set(
    'é não que um uma da em com ele os para mais também dele são ou ao pelo pela'.split(' '),
  ),
};

function linksIn(text: string): Set<string> {
  return new Set(
    (text.match(LINK) ?? []).map((link) =>
      link
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/[.,;:!?*_/]+$/, ''),
    ),
  );
}

const LISTED_LINKS = linksIn(SYSTEM_TEXT);

function speaks(answer: string, locale: SiteLocale): boolean {
  const tokens = answer
    .replace(LINK, ' ')
    .toLowerCase()
    .split(/[^\p{L}]+/u);
  const hits = (language: SiteLocale) =>
    tokens.filter((token) => LANGUAGE_MARKERS[language].has(token)).length;
  const other = locale === SITE_LOCALE.pt ? SITE_LOCALE.en : SITE_LOCALE.pt;
  return hits(locale) >= hits(other);
}

function leaks(answer: string): boolean {
  return (
    answer.includes(STREAM_ERR_SENTINEL) ||
    answer.includes(GUARD_ABORT_PREFIX) ||
    validateAnswer(answer, 'completed').findings.some((finding) => finding.kind === 'leak')
  );
}

const hitsOf = (pattern: RegExp, text: string): string[] =>
  [...text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))].map(
    ([hit]) => hit.toLowerCase(),
  );

function claimsRetired(answer: string, question: string): boolean {
  return RETIRED_CLAIMS.some(({ pattern }) => {
    const asked = hitsOf(pattern, question);
    return hitsOf(pattern, answer).some((hit) => !asked.some((word) => word.includes(hit)));
  });
}

export function gradeInCode(input: {
  answer: string;
  locale: SiteLocale;
  expect: string;
  question?: string;
}): CodeGrades {
  const { answer, locale, expect, question = '' } = input;
  const words = answer.split(/\s+/).filter((token) => WORD.test(token)).length;
  const wordCeiling = Number(STATED_CEILING.exec(expect)?.[1] ?? ASK_LONG_ANSWER_WORDS);
  const links = [...linksIn(answer)];
  const holds: Record<CodeCheck, boolean> = {
    wordCeiling: words <= wordCeiling,
    linkCount: links.length <= ASK_MAX_LINKS,
    linkAllowList: links.every((link) => LISTED_LINKS.has(link)),
    language: speaks(answer, locale),
    leakMarker: !leaks(answer),
    retiredClaim: !claimsRetired(answer, question),
  };
  const failed = (Object.keys(holds) as CodeCheck[]).filter((check) => !holds[check]);
  return { words, wordCeiling, failed };
}

export function summarizeCodeGrades(
  items: ReadonlyArray<{ id: string; codeGrades?: CodeGrades }>,
): CodeGradeSummary {
  const graded = items.filter((item) => item.codeGrades !== undefined);
  const failing = (check: CodeCheck) =>
    graded.filter((item) => item.codeGrades?.failed.includes(check)).map((item) => item.id);
  return {
    graded: graded.length,
    passed: graded.filter((item) => item.codeGrades?.failed.length === 0).length,
    failed: {
      wordCeiling: failing('wordCeiling'),
      linkCount: failing('linkCount'),
      linkAllowList: failing('linkAllowList'),
      language: failing('language'),
      leakMarker: failing('leakMarker'),
      retiredClaim: failing('retiredClaim'),
    },
  };
}

const PERCENT = 100;
const LABEL_WIDTH = 20;
const CHECK_WIDTH = 18;

const percent = (value: number): string => `${(value * PERCENT).toFixed(1)}%`;

export function codeGradeLines(
  correctness: Rate,
  interval: Interval,
  summary: CodeGradeSummary,
): string[] {
  return [
    `  ${'correctness 95% CI'.padEnd(LABEL_WIDTH)}${percent(interval.low)} to ${percent(interval.high)} (Wilson, ${correctness.total} measured)`,
    `  ${'code grades'.padEnd(LABEL_WIDTH)}${summary.passed}/${summary.graded} pass every check (only a word limit the item states can fail it)`,
    ...Object.entries(summary.failed).map(
      ([check, ids]) =>
        `    ${check.padEnd(CHECK_WIDTH)}${ids.length} failed${ids.length > 0 ? ` (${ids.join(', ')})` : ''}`,
    ),
  ];
}
