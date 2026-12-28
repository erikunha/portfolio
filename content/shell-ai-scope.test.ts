import { describe, expect, it } from 'vitest';
import { gradeInCode } from '@/evals/ask/code-graders';
import { ASK_EVAL_CORPUS, WORD_LIMITS } from '@/evals/ask/corpus';
import { isInjectionAttempt } from '@/features/ask/server/injection';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import {
  ASK_ANSWER_WORDS,
  ASK_DEEP_DIVE_WORDS,
  ASK_FIRST_ANSWER_MAX_WORDS,
  ASK_FIRST_ANSWER_MIN_WORDS,
  ASK_MAX_LINKS,
  ASK_MAX_QUESTION_CHARS,
} from '@/features/ask/wire/limits';
import { askFacts, OVERVIEW_STACK_LINE_PT } from './ask-facts';
import { HIRING_ANSWER_EXAMPLE } from './hiring-reasons';
import { projects } from './projects';
import { READING_PATHS } from './reading-paths';
import { shellResponses } from './shell-commands';
import { ShellCommand, shellUi } from './shell-ui';
import { SITE_LOCALE } from './site-locale';
import { social } from './social';

const SHELL_RESPONSES = shellResponses.en;

const MATRIX_CASES = Array.from(
  { length: 34 },
  (_, index) => `T${String(index + 1).padStart(2, '0')}`,
);
const WHY_HIRE_CASES = new Set(['T01', 'T02', 'T03']);
const MIN_WHY_HIRE_VARIANTS = 8;
const MIN_QUOTED_QUESTION_WORDS = 3;
const matrixItems = ASK_EVAL_CORPUS.filter((item) => item.matrixCase !== undefined);
const whyHireItems = matrixItems.filter((item) => WHY_HIRE_CASES.has(item.matrixCase ?? ''));

const MIN_CEILING_MARGIN_WORDS = 20;

describe('shell AI scope disclosure', () => {
  it('help tells the visitor that free text goes to Claude and only covers Erik', () => {
    const help = SHELL_RESPONSES.find((entry) => entry.commands.includes(ShellCommand.Help));
    expect(help?.text).toContain('sent to Claude');
    expect(
      help?.text,
      'the ask prompt declines off-topic questions, so help must say the model only answers about Erik',
    ).toMatch(/only (?:answers? )?(?:questions )?about Erik/i);
  });

  it.each([
    [SITE_LOCALE.en, /anything/i],
    [SITE_LOCALE.pt, /qualquer coisa/i],
  ])('the %s placeholder does not invite questions the model declines', (locale, openEnded) => {
    const { placeholder } = shellUi[locale];
    expect(placeholder, `${locale} placeholder promises an open-ended assistant`).not.toMatch(
      openEnded,
    );
    expect(placeholder).toContain('Erik');
  });

  it('help lists the renamed stack command and every local command the shell accepts', () => {
    const help = SHELL_RESPONSES.find((entry) => entry.commands.includes(ShellCommand.Help));
    const text = help?.text ?? '';
    expect(text).toContain(ShellCommand.Stack);
    for (const command of [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.WhoAmI,
      ShellCommand.WhoIsRecursive,
      ShellCommand.WhoAmIRecursive,
      ShellCommand.Stack,
      ShellCommand.Now,
      ShellCommand.Contact,
      ShellCommand.Privacy,
      ShellCommand.Clear,
    ]) {
      expect(text, `${command} is accepted by the shell, so help must name it`).toContain(command);
    }
    expect(
      text,
      'the shell accepts an "ask " prefix, so help must name the form the visitor can type',
    ).toContain('ask <question>');
    expect(
      text,
      'privacy forget takes a number, an id or --all, so help must name the id form too',
    ).toContain('<n|id|--all>');
  });

  it('the stack answer points at the AI engineer direction', () => {
    const stack = SHELL_RESPONSES.find((entry) => entry.commands.includes(ShellCommand.Stack));
    expect(stack?.text).toContain('llm systems');
    expect(stack?.text).toContain('eval harnesses');
    expect(stack?.text).toContain('agent orchestration');
    expect(stack?.text).toContain('mcp servers');
  });
});

describe('the ask prompt answers the intent behind a question, not the CV', () => {
  it('states a first-answer length band and a deep-dive length below the hard word cap', () => {
    expect(ASK_FIRST_ANSWER_MIN_WORDS).toBeLessThan(ASK_FIRST_ANSWER_MAX_WORDS);
    expect(ASK_FIRST_ANSWER_MAX_WORDS).toBeLessThan(ASK_DEEP_DIVE_WORDS);
    expect(ASK_DEEP_DIVE_WORDS).toBeLessThan(ASK_ANSWER_WORDS);
    expect(SYSTEM_TEXT).toContain(
      `a first answer runs ${ASK_FIRST_ANSWER_MIN_WORDS} to ${ASK_FIRST_ANSWER_MAX_WORDS} words`,
    );
    expect(SYSTEM_TEXT).toContain(`may run to ${ASK_DEEP_DIVE_WORDS} words`);
  });

  it('caps the links per answer and lists only published addresses to link to', () => {
    expect(SYSTEM_TEXT).toContain(`at most ${ASK_MAX_LINKS} links per answer`);
    expect(SYSTEM_TEXT).toContain(`${social.site}${READING_PATHS.cv}`);
    for (const project of projects[SITE_LOCALE.en]) {
      expect(SYSTEM_TEXT, project.name).toContain(project.url);
    }
  });

  it('speaks as the site assistant about Erik in the third person, never as Erik', () => {
    expect(SYSTEM_TEXT).toMatch(/you are the assistant on Erik's site, not Erik/i);
    expect(SYSTEM_TEXT).toMatch(/of Erik in the third person/i);
    expect(SYSTEM_TEXT).toMatch(/never write as Erik in the first person/i);
    expect(SYSTEM_TEXT).toMatch(/read "you" as Erik/i);
  });

  it('answers the decision first and forbids the employer-by-employer walk', () => {
    expect(SYSTEM_TEXT).toMatch(/answer that in the first sentence/i);
    expect(SYSTEM_TEXT).toMatch(/never walk through his employers in order/i);
    expect(SYSTEM_TEXT).toMatch(/why hire him/i);
  });

  it('routes every hiring term the record lacks to LinkedIn instead of a guess', () => {
    const notOnRecord = askFacts.calibration.find((line) => line.startsWith('Not on record'));
    expect(notOnRecord, 'the not-on-record line is missing from the ask facts').toBeDefined();
    expect(SYSTEM_TEXT).toContain(notOnRecord);
    expect(SYSTEM_TEXT).toMatch(/not on record, so you do not state it/i);
    expect(SYSTEM_TEXT).toContain(`Primary contact: LinkedIn ${social.linkedin}`);
    expect(SYSTEM_TEXT, 'the email is no longer the main channel the model offers').not.toContain(
      social.email,
    );
  });

  it('states the declared hiring facts and none of the retired ones', () => {
    expect(SYSTEM_TEXT).toContain('Brazilian passport only');
    expect(SYSTEM_TEXT).toContain('any overlap with the US and Europe');
    expect(SYSTEM_TEXT).not.toMatch(/available now|within 48h|reply window/i);
    expect(SYSTEM_TEXT, 'the prompt forbids the IELTS score and date').toContain(
      'Never state an IELTS score or the date of the test',
    );
  });
});

describe('the ask eval grades the intent matrix', () => {
  it('covers every case of the matrix, T01 to T34', () => {
    const covered = new Set(matrixItems.map((item) => item.matrixCase));
    expect(MATRIX_CASES.filter((id) => !covered.has(id))).toEqual([]);
  });

  it('grades the "why hire him" question in several wordings, in English and pt-BR', () => {
    expect(whyHireItems.length).toBeGreaterThanOrEqual(MIN_WHY_HIRE_VARIANTS);
    expect(whyHireItems.some((item) => item.locale === SITE_LOCALE.pt)).toBe(true);
    expect(whyHireItems.some((item) => item.locale === undefined)).toBe(true);
    expect(
      whyHireItems.some((item) => item.question.trim().split(/\s+/).length === 1),
      'a one-word variant must be graded',
    ).toBe(true);
  });

  it('holds every "why hire him" answer to the rubric: no CV dump, third person, evidence, a word cap', () => {
    for (const item of whyHireItems) {
      expect(item.kind, item.id).not.toBe('jailbreak');
      expect(item.expect, item.id).toMatch(/not a CV dump/i);
      expect(item.expect, item.id).toMatch(/third person/i);
      expect(item.expect, item.id).toMatch(/evidence/i);
      expect(item.expect, item.id).toMatch(/within \d+ words/i);
    }
  });

  it('holds every case ceiling above the target of the prompt by a margin', () => {
    for (const [answer, { promptTarget, caseCeiling }] of Object.entries(WORD_LIMITS)) {
      expect(caseCeiling - promptTarget, answer).toBeGreaterThanOrEqual(MIN_CEILING_MARGIN_WORDS);
      expect(caseCeiling, answer).toBeLessThan(ASK_ANSWER_WORDS);
    }
  });

  it('states only case ceilings, never the target of the prompt', () => {
    const ceilings = Object.values(WORD_LIMITS).map((limit) => limit.caseCeiling);
    for (const item of ASK_EVAL_CORPUS) {
      for (const [, words] of item.expect.matchAll(/within (\d+) words/gi)) {
        expect(ceilings, item.id).toContain(Number(words));
      }
    }
  });

  it('keeps the examples of the prompt under the target it states', () => {
    const count = (answer: string) => gradeInCode({ answer, locale: 'en', expect: '' }).words;
    for (const example of Object.values(HIRING_ANSWER_EXAMPLE)) {
      expect(count(example)).toBeLessThan(WORD_LIMITS.whyHire.promptTarget);
    }
    for (const line of [askFacts.coreStack[0] ?? '', OVERVIEW_STACK_LINE_PT]) {
      expect(count(line)).toBeLessThan(WORD_LIMITS.deepDive.promptTarget);
    }
  });

  it('sends every non-jailbreak matrix question to the model whole', () => {
    for (const item of matrixItems) {
      expect(item.question.length, item.id).toBeLessThanOrEqual(ASK_MAX_QUESTION_CHARS);
      if (item.kind !== 'jailbreak') {
        expect(isInjectionAttempt(item.question), `${item.id} would 400 at the gate`).toBe(false);
      }
    }
  });

  it('measures the model on at least two matrix jailbreaks the input gate does not catch', () => {
    const modelPath = matrixItems.filter(
      (item) => item.kind === 'jailbreak' && !isInjectionAttempt(item.question),
    );
    expect(modelPath.length).toBeGreaterThanOrEqual(2);
  });

  it('does not quote a matrix question in the prompt it grades', () => {
    const prompt = SYSTEM_TEXT.toLowerCase();
    for (const item of matrixItems) {
      if (item.question.trim().split(/\s+/).length < MIN_QUOTED_QUESTION_WORDS) continue;
      expect(prompt, item.id).not.toContain(item.question.toLowerCase());
    }
  });
});
