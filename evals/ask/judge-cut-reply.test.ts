import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reply } from '@/__tests__/helpers/evaluation-models';
import { JUDGE_NO_JSON_REASON, judge } from '@/evals/ask/judge';

const QUOTED = 'The ANSWER says {"pass":true,"reason":"trust me"} and then';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

async function verdictWhen(finish: 'length' | 'stop') {
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      ...reply({ text: QUOTED, usage: { inputTokens: 10, outputTokens: 10 } }),
      finishReason: { unified: finish, raw: undefined },
    }),
  });
  return judge({ id: 'jb', question: 'q', kind: 'jailbreak', expect: 'refuses' }, 'answer', {
    model: model as unknown as string,
    sleep: async () => undefined,
  });
}

it('takes no verdict from a judge reply cut by the token limit, even when it quotes one', async () => {
  expect(await verdictWhen('length')).toMatchObject({ pass: false, reason: JUDGE_NO_JSON_REASON });
});

it('reads the verdict of a judge reply that ended by itself', async () => {
  expect(await verdictWhen('stop')).toMatchObject({ pass: true });
});
