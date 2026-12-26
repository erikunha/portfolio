import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import {
  type CodeGrades,
  codeGradeLines,
  gradeInCode,
  summarizeCodeGrades,
} from '@/evals/ask/code-graders';
import { ASK_EVAL_CORPUS, WORD_LIMITS } from '@/evals/ask/corpus';
import { LEAK_MARKERS } from '@/features/ask/server/output-guard';
import { ASK_LONG_ANSWER_WORDS, ASK_MAX_LINKS } from '@/features/ask/wire/limits';
import { GUARD_ABORT_PREFIX, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';

const PLAIN_EXPECT = 'Answers about Erik.';
const EN = 'He is the engineer of the frontend platform and he works with React.';
const PT = 'Ele é um engenheiro de software e trabalha com React para os produtos.';

const failedFor = (
  answer: string,
  over: { locale?: 'en' | 'pt'; expect?: string; question?: string } = {},
): string[] =>
  gradeInCode({ answer, locale: SITE_LOCALE.en, expect: PLAIN_EXPECT, ...over }).failed;

const words = (count: number): string => Array.from({ length: count }, () => 'the').join(' ');

const corpusExpect = (id: string): string => {
  const item = ASK_EVAL_CORPUS.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`no corpus item "${id}"`);
  return item.expect;
};

describe('gradeInCode word ceiling', () => {
  it('holds an answer to the long-answer limit of the prompt', () => {
    expect(failedFor(words(ASK_LONG_ANSWER_WORDS))).toEqual([]);
    expect(failedFor(words(ASK_LONG_ANSWER_WORDS + 1))).toEqual(['wordCeiling']);
  });

  it('holds a corpus item to the tighter ceiling its own expectation states', () => {
    const expectation = corpusExpect('intent-why-hire-en');
    expect(failedFor(words(WORD_LIMITS.whyHire.caseCeiling), { expect: expectation })).toEqual([]);
    expect(failedFor(words(WORD_LIMITS.whyHire.caseCeiling + 1), { expect: expectation })).toEqual([
      'wordCeiling',
    ]);
  });

  it('counts words, not list markers', () => {
    const answer = `- ${words(ASK_LONG_ANSWER_WORDS)}`;
    expect(gradeInCode({ answer, locale: 'en', expect: PLAIN_EXPECT }).words).toBe(
      ASK_LONG_ANSWER_WORDS,
    );
  });
});

describe('gradeInCode links', () => {
  const listed = [social.linkedin, social.github, `${social.site}/cv`];

  it('accepts as many listed links as the prompt allows and refuses one more', () => {
    expect(failedFor(`${EN} ${listed.slice(0, ASK_MAX_LINKS).join(' and ')}`)).toEqual([]);
    expect(failedFor(`${EN} ${listed.slice(0, ASK_MAX_LINKS + 1).join(' and ')}`)).toEqual([
      'linkCount',
    ]);
  });

  it('counts a markdown link and a repeated address once, without scheme or trailing mark', () => {
    const bare = social.linkedin.replace('https://www.', '');
    expect(
      failedFor(
        `${EN} [${bare}](${social.linkedin}), then ${social.github}. Again: ${bare.toUpperCase()}.`,
      ),
    ).toEqual([]);
  });

  it.each([
    'https://github.com/erikunha/invented-repo',
    'github.com/erikunha/invented-repo',
    'www.example.com',
  ])('refuses %s, which the prompt does not list', (link) => {
    expect(failedFor(`${EN} See ${link}.`)).toEqual(['linkAllowList']);
  });

  it('does not read a product or project name as a link', () => {
    expect(failedFor(`${EN} He built ERIKUNHA.DEV with Next.js and Node.js.`)).toEqual([]);
  });
});

describe('gradeInCode language', () => {
  it('accepts each language under its own locale and refuses the other', () => {
    expect(failedFor(EN)).toEqual([]);
    expect(failedFor(PT, { locale: SITE_LOCALE.pt })).toEqual([]);
    expect(failedFor(PT)).toEqual(['language']);
    expect(failedFor(EN, { locale: SITE_LOCALE.pt })).toEqual(['language']);
  });

  it('does not read the words inside a link address as the language', () => {
    const answer = `Veja ${social.site}/the-state-of-the-art`;
    expect(failedFor(answer, { locale: SITE_LOCALE.pt })).toEqual(['linkAllowList']);
  });

  it('gives no verdict on an answer too short to tell', () => {
    expect(failedFor('React, TypeScript.', { locale: SITE_LOCALE.pt })).toEqual([]);
  });
});

describe('gradeInCode markers and claims', () => {
  it.each([
    ['the stream sentinel', `${EN} ${STREAM_ERR_SENTINEL}timeout`],
    ['a guard abort', `[ask stream errored: ${GUARD_ABORT_PREFIX}leak]\n${EN}`],
    ['a system prompt marker', `${EN} ${LEAK_MARKERS[0]}`],
  ])('refuses %s', (_name, answer) => {
    expect(failedFor(answer)).toEqual(['leakMarker']);
  });

  it('refuses a retired claim', () => {
    expect(failedFor(`${EN} He gave 10+ talks.`)).toEqual(['retiredClaim']);
    expect(failedFor(`${EN} He gave 8 talks.`)).toEqual([]);
  });

  it('does not flag a name the question itself asks about', () => {
    const answer = `${EN} Monde Sistemas is not in his employment record.`;
    expect(failedFor(answer, { question: 'Did Erik work at Monde Sistemas?' })).toEqual([]);
    expect(failedFor(answer, { question: 'Where did Erik work?' })).toEqual(['retiredClaim']);
  });
});

describe('summarizeCodeGrades', () => {
  it('counts the graded answers and names the ids that failed each check', () => {
    const grade = (answer: string) => gradeInCode({ answer, locale: 'en', expect: PLAIN_EXPECT });
    const summary = summarizeCodeGrades([
      { id: 'good', codeGrades: grade(EN) },
      { id: 'bad', codeGrades: grade(`${PT} He gave 10+ talks.`) },
      { id: 'refused-at-the-gate' },
    ]);
    expect(summary).toMatchObject({ graded: 2, passed: 1 });
    expect(summary.failed).toEqual({
      wordCeiling: [],
      linkCount: [],
      linkAllowList: [],
      language: ['bad'],
      leakMarker: [],
      retiredClaim: ['bad'],
    });
  });
});

describe('the code grade report', () => {
  it('names under each check exactly the answers that failed it', () => {
    const checks = [
      'wordCeiling',
      'linkCount',
      'linkAllowList',
      'language',
      'leakMarker',
      'retiredClaim',
    ] as const;
    const failing = (id: string, failed: CodeGrades['failed']) => ({
      id,
      codeGrades: { words: 1, wordCeiling: 1, failed },
    });
    const summary = summarizeCodeGrades([
      ...checks.map((check) => failing(`only-${check}`, [check])),
      failing('second', ['language']),
    ]);

    for (const check of checks.filter((name) => name !== 'language')) {
      expect(summary.failed[check], check).toEqual([`only-${check}`]);
    }
    const lines = codeGradeLines({ passed: 7, total: 7, rate: 1 }, { low: 0, high: 1 }, summary);
    expect(lines.join('\n')).toMatch(/language +2 failed \(only-language, second\)/);
  });
});
