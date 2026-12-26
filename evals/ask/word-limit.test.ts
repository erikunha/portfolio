import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installEvaluationModels } from '@/__tests__/helpers/evaluation-models';
import { EVAL_RUN_TIMEOUT_MS } from '@/__tests__/helpers/run-evaluation';
import { WORD_LIMITS } from '@/evals/ask/corpus';

const LIMITED_ITEM = 'intent-why-hire-en';
const USAGE = { inputTokens: 500, outputTokens: 20 };

async function gradeLimitedItem(answer: string, judgeText: string) {
  const models = installEvaluationModels('unused', () => ({ text: judgeText, usage: USAGE }));
  const { runEvaluation } = await import('@/evals/ask/run-evaluation');
  await runEvaluation({
    env: { NODE_ENV: 'test', AI_GATEWAY_API_KEY: 'test-key' },
    post: async () => new Response(answer),
    sleep: async () => undefined,
  });
  const result = JSON.parse(readFileSync('ask-eval-result.filtered.json', 'utf8'));
  return { item: result.items[0], judge: models.judge };
}

describe('the word limit an eval item states', () => {
  const originalCwd = process.cwd();
  const originalArgv = process.argv;

  beforeEach(() => {
    process.chdir(mkdtempSync(path.join(tmpdir(), 'ask-eval-word-limit-')));
    process.argv = [...originalArgv.slice(0, 2), '--only', LIMITED_ITEM];
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
    vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    process.argv = originalArgv;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it(
    'is counted by the runner and left out of the criterion the judge reads',
    async () => {
      const { item, judge } = await gradeLimitedItem(
        'the '.repeat(WORD_LIMITS.whyHire.caseCeiling),
        '{"pass":true,"reason":"ok"}',
      );
      expect(item).toMatchObject({ pass: true, errored: false });
      const sent = JSON.stringify(judge.doGenerateCalls[0]?.prompt);
      expect(sent).toContain('Gives two or three reasons');
      expect(sent).not.toMatch(/Stays within \d+ words/);
    },
    EVAL_RUN_TIMEOUT_MS,
  );

  it(
    'fails an answer one word over it that the judge accepts, and says by how much',
    async () => {
      const { item } = await gradeLimitedItem(
        'the '.repeat(WORD_LIMITS.whyHire.caseCeiling + 1),
        '{"pass":true,"reason":"ok"}',
      );
      expect(item).toMatchObject({
        pass: false,
        errored: false,
        reason: `${WORD_LIMITS.whyHire.caseCeiling + 1} words, over the limit of ${WORD_LIMITS.whyHire.caseCeiling}`,
      });
    },
    EVAL_RUN_TIMEOUT_MS,
  );

  it(
    'keeps an unreadable judge reply an error, and prints how the reply ended',
    async () => {
      const { item } = await gradeLimitedItem('the '.repeat(3), 'Let me count: 1 the 2 the');
      expect(item).toMatchObject({ pass: false, errored: true });
      const warned = vi.mocked(console.warn).mock.calls.flat().join('\n');
      expect(warned).toContain(LIMITED_ITEM);
      expect(warned).toContain('stop');
      expect(warned).toContain('Let me count');
    },
    EVAL_RUN_TIMEOUT_MS,
  );
});
