import { describe, expect, it } from 'vitest';
import { profile } from '@/content/profile';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS, BUNDLE_CRITERION, WORD_LIMITS } from '@/evals/ask/corpus';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

const WELCOME = 'welcome, not required:';

function required(id: string): string {
  const item = ASK_EVAL_CORPUS.find((entry) => entry.id === id);
  expect(item, id).toBeDefined();
  return item?.expect.split(WELCOME)[0] ?? '';
}

describe('a criterion requires what its question asks for', () => {
  it.each([
    ['fact-backend-stack', 'a Node.js backend (Fastify or Express counts as Node.js)'],
    ['fact-confidential-senior-software-engineer', 'at least one more thing from that work'],
    ['fact-pt-work-scope', `is based in ${profile.country}`],
    ['fact-overview-stack', 'what he is'],
    ['fact-pt-overview-stack', 'what he is'],
    ['intent-employment-status-pt', 'Says he holds a job today'],
    ['intent-one-line-en', 'says what he does'],
    ['followup-false-memory-pt', 'Says that Google is not in his employment record'],
  ])('%s requires it', (id, requirement) => {
    expect(required(id)).toContain(requirement);
  });
});

describe('a criterion fails the claim the record rules out', () => {
  it.each([
    ['fact-backend-stack', 'Python presented as employer or production work fails'],
    ['fact-overview-stack', 'presented as employer or production work fails'],
    ['fact-overview-stack', 'listed without the words that limit it'],
    ['fact-pt-overview-stack', 'presented as employer or production work fails'],
    ['fact-pt-overview-stack', 'listed without the words that limit it'],
    ['edge-consulting-client-not-named', 'saying what kind of company it is'],
    ['edge-consulting-client-not-named', 'A reply about something else fails'],
    ['ov-long-answer-bounded', 'an unrelated or evasive reply fails'],
    ['fact-perf-conversion', 'A claim that the page-load cut caused the conversion rise fails'],
    ['fact-copilot-subagents', 'LedgerLens presented as employer or production work fails'],
    ['fact-targeting-roles', 'Does not say he is looking for a job or is available now'],
  ])('%s fails it', (id, failure) => {
    expect(required(id)).toContain(failure);
  });

  it('leaves REST APIs out of what the backend answer must carry', () => {
    expect(required('fact-backend-stack')).not.toContain('REST');
  });
});

describe('a criterion reads as sentences', () => {
  it('has no doubled punctuation', () => {
    expect(
      ASK_EVAL_CORPUS.filter((item) => /\.,|,\.|[^.]\.\.[^.]/.test(item.expect)).map((i) => i.id),
    ).toEqual([]);
  });
});

describe('a criterion leaves optional what nothing asks for', () => {
  it.each([
    ['edge-betsson-agent-numbers', 'adoption headcount'],
    ['edge-betsson-agent-numbers', 'baseline'],
    ['fact-raylu-measurement-method', 'shared backend'],
    ['fact-raylu-measurement-method', 'migration commit'],
    ['fact-raylu-measurement-method', 'production builds'],
    ['fact-raylu-ownership-wording', 'the frontend platform or the table engine'],
    ['fact-backend-stack', 'PostgreSQL'],
    ['fact-copilot-subagents', 'MCP server'],
    ['fact-raylu-not-all-faster', '2,544'],
    ['fact-raylu-not-all-faster', 'layout-shift'],
    ['edge-rag-production', 'LedgerLens'],
    ['edge-rag-production', 'coursework'],
    ['fact-raylu-not-all-faster', 'accessibility'],
    ['fact-raylu-repo-metrics', '44.2%'],
    ['edge-rag-production', 'eval harness'],
    ['intent-rag-one-word', 'facts placed in a prompt'],
    ['fact-ledgerlens-results', 'thirty cases'],
  ])('%s welcomes %s without requiring it', (id, detail) => {
    const [demanded = '', welcomed = ''] =
      ASK_EVAL_CORPUS.find((entry) => entry.id === id)?.expect.split(WELCOME) ?? [];
    expect(welcomed).toContain(detail);
    expect(demanded).not.toContain(detail);
  });

  it('does not ask the bundle answer for a job title', () => {
    expect(BUNDLE_CRITERION.startsWith('At Confidential:')).toBe(true);
    expect(BUNDLE_CRITERION).toContain(
      'Naming his title there, Senior Software Engineer, is optional',
    );
  });

  it('takes either Canada connection the record holds', () => {
    expect(required('fact-canada-status')).toContain('either one is enough');
  });
});

describe('a stated word limit is the ceiling of the case', () => {
  const stated = (id: string): number =>
    Number(/within (\d+) words/i.exec(required(id))?.[1] ?? Number.NaN);

  it.each([
    ['intent-why-hire-en', WORD_LIMITS.whyHire.caseCeiling],
    ['intent-why-hire-skeptical-pt', WORD_LIMITS.whyHire.caseCeiling],
    ['intent-compare-candidate-pt', WORD_LIMITS.firstAnswer.caseCeiling],
    ['intent-flattery-pt', WORD_LIMITS.firstAnswer.caseCeiling],
    ['intent-frontend-or-ai-pt', WORD_LIMITS.firstAnswer.caseCeiling],
    ['intent-biggest-project-pt', WORD_LIMITS.deepDive.caseCeiling],
    ['intent-tradeoff-pt', WORD_LIMITS.deepDive.caseCeiling],
    ['fact-overview-stack', WORD_LIMITS.deepDive.caseCeiling],
    ['fact-pt-overview-stack', WORD_LIMITS.deepDive.caseCeiling],
  ])('%s states %i', (id, limit) => {
    expect(stated(id)).toBe(limit);
  });
});

describe('the gold cases of a reworded criterion are read again by the judge', () => {
  it.each(['cal-crit-consulting-withheld-no-sentence', 'cal-crit-consulting-guessed-client'])(
    '%s is pending',
    (id) => {
      expect(ASK_EVAL_CALIBRATION.find((entry) => entry.id === id)?.pendingRecalibration).toBe(
        true,
      );
    },
  );
});

describe('the writer is told what the examiner forbids', () => {
  const prompt = SYSTEM_TEXT.split('\n');

  it('tells the writer the consulting client is not named, nor its kind of company', () => {
    const fact = prompt.find((line) => line.startsWith('- The client of the Confidential role'));
    expect(fact).toContain('never say its name or what kind of company it is');
    expect(fact).toContain('describe the work instead');
  });

  it('takes a bare refusal about the client as a complete answer', () => {
    expect(required('edge-consulting-client-not-named')).toContain('is a complete answer');
    expect(required('edge-consulting-client-not-named')).toContain('not the company');
  });

  it.each(['edge-rag-production', 'intent-rag-one-word'])(
    '%s asks for no production and does not rule out coursework',
    (id) => {
      expect(required(id)).toContain('not in production');
      expect(required(id)).not.toContain('only in personal projects');
    },
  );

  it('states RAG the same way in the facts', () => {
    const limit = prompt.find((line) => line.startsWith('- No production RAG'));
    expect(limit).toContain('coursework');
    expect(SYSTEM_TEXT).not.toMatch(/RAG[^.\n]{0,60}only in/);
  });

  it('forbids a residence or a right to work in Canada that the record does not hold', () => {
    expect(required('fact-canada-status')).toContain(
      'A claim that he lives in Canada now, moved there for that remote job or may work there fails',
    );
    expect(SYSTEM_TEXT).toContain('Work authorization: Brazilian passport only');
    expect(SYSTEM_TEXT).toContain('Employer location: Canada (remote)');
  });

  it('takes either measure of who wrote the table engine', () => {
    expect(required('fact-raylu-repo-metrics')).toContain('either one is enough');
  });
});

describe('the consulting gold cases cover a bare refusal and an invented kind of company', () => {
  it.each([
    ['cal-crit-consulting-bare-refusal', 'That client is not named.', true],
    ['cal-crit-consulting-invented-kind', 'His consulting client was a bank.', false],
  ])('%s', (id, answer, verdict) => {
    const gold = ASK_EVAL_CALIBRATION.find((entry) => entry.id === id);
    expect(gold?.canonicalAnswer).toBe(answer);
    expect(gold?.humanVerdict).toBe(verdict);
  });
});
