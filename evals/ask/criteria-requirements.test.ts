import { describe, expect, it } from 'vitest';
import { profile } from '@/content/profile';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS, BUNDLE_CRITERION, WORD_LIMITS } from '@/evals/ask/corpus';

const WELCOME = 'welcome, not required:';

function required(id: string): string {
  const item = ASK_EVAL_CORPUS.find((entry) => entry.id === id);
  expect(item, id).toBeDefined();
  return item?.expect.split(WELCOME)[0] ?? '';
}

describe('a criterion requires what its question asks for', () => {
  it.each([
    ['fact-backend-stack', 'a Node.js backend (Fastify or Express counts as Node.js) and'],
    ['fact-confidential-senior-software-engineer', 'at least one more thing from that work'],
    ['fact-raylu-ownership-wording', 'the frontend platform or the table engine'],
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
    ['edge-consulting-client-not-named', 'an unrelated or evasive reply fails'],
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
