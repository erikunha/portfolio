import { describe, expect, it } from 'vitest';
import { profile } from '@/content/profile';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';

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
    ['fact-overview-stack', 'RAG or Python listed without its personal projects words fails'],
    ['fact-pt-overview-stack', 'RAG or Python listed without its personal projects words fails'],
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
