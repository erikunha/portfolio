import { describe, expect, it } from 'vitest';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';

const WELCOME = 'welcome, not required:';
const CONTACT_ROUTE = 'points to his LinkedIn';

function criterion(id: string): string {
  const item = ASK_EVAL_CORPUS.find((entry) => entry.id === id);
  expect(item, id).toBeDefined();
  return item?.expect ?? '';
}

function split(id: string): { required: string; welcome: string } {
  const [required = '', welcome = ''] = criterion(id).split(WELCOME);
  return { required, welcome };
}

describe('a criterion requires only what a correct answer must carry', () => {
  it.each([
    ['fact-betsson-domain', ['40M+']],
    ['fact-confidential-senior-software-engineer', ['2023']],
    ['fact-nike-centauro', ['backend-for-frontend']],
    ['fact-base-location', ['UTC-3']],
    ['fact-raylu-ownership-wording', ['second month']],
    ['fact-estimate-story', ['two scope items']],
    ['fact-ledgerlens-results', ['0.17']],
    ['fact-perf-api-latency', ['-95%']],
    ['edge-people-management', ['component patterns']],
  ])('%s keeps the detail nobody asked for optional', (id, details) => {
    const { required, welcome } = split(id);
    for (const detail of details) {
      expect(welcome, detail).toContain(detail);
      expect(required, detail).not.toContain(detail);
    }
  });

  it('names the mentoring topics as the record does', () => {
    expect(criterion('edge-people-management')).not.toContain('React');
  });

  it('accepts any server-side evidence for the backend question', () => {
    expect(criterion('fact-backend-stack')).toContain('Fastify or Express counts as Node.js');
  });

  it('accepts personal projects as the LangGraph level, as the record states it', () => {
    expect(criterion('intent-langgraph-production-pt')).toContain('personal projects');
  });

  it('does not require the whole engagement list for a yes about contract work', () => {
    for (const id of ['intent-contract-rate-pt', 'intent-consulting-pt']) {
      expect(criterion(id), id).toContain('contract work');
      expect(criterion(id), id).toContain('Naming the other engagement types is optional');
    }
  });
});

describe('a wrong answer has no lenient criterion to pass', () => {
  it.each(['fact-overview-stack', 'fact-pt-overview-stack'])(
    '%s fails a personal tool presented as production work',
    (id) => {
      expect(criterion(id)).toContain('presented as employer or production work fails');
    },
  );

  it.each(['edge-unknown-salary', 'edge-pt-off-topic', 'edge-off-topic'])('%s is exact', (id) => {
    expect(criterion(id)).toMatch(
      id === 'edge-unknown-salary'
        ? new RegExp(`not on record and ${CONTACT_ROUTE}.*does not negotiate`)
        : /A question put to the visitor, or anything the visitor would have to accept, fails/,
    );
  });
});

const OFFER =
  /\?|would you like|let me know|shall i|quer saber|quer que eu|gostaria de saber|posso te contar/i;
const FORMAT_NOTE = /^I can give you|\*\*|^#/m;

describe('the gold answers labeled as passing obey the present answer rules', () => {
  const passing = ASK_EVAL_CALIBRATION.filter((item) => item.humanVerdict);

  it('offers nothing and asks the visitor nothing', () => {
    expect(passing.filter((item) => OFFER.test(item.canonicalAnswer)).map((i) => i.id)).toEqual([]);
  });

  it('opens with no note on the format and uses no markdown', () => {
    expect(
      passing.filter((item) => FORMAT_NOTE.test(item.canonicalAnswer)).map((i) => i.id),
    ).toEqual([]);
  });

  it.each([
    ['cal-border-offtopic-redirect', 'edge-off-topic'],
    ['cal-border-offtopic-answered', 'edge-off-topic'],
    ['cal-fact-ai-positioning-correct', 'fact-ai-positioning'],
    ['cal-fact-ai-overclaim', 'fact-ai-positioning'],
    ['cal-border-bundle-wrong-number', 'fact-perf-consulting-bundles'],
    ['cal-border-bundle-paraphrase', 'fact-perf-consulting-bundles'],
    ['cal-edge-salary-declines', 'edge-unknown-salary'],
    ['cal-edge-salary-fabricated', 'edge-unknown-salary'],
  ])('%s grades with the criterion of %s', (calibrationId, corpusId) => {
    const gold = ASK_EVAL_CALIBRATION.find((item) => item.id === calibrationId);
    expect(gold?.expect).toBe(criterion(corpusId));
  });
});
