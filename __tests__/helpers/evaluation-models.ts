import { MockLanguageModelV4, MockProviderV4 } from 'ai/test';
import { vi } from 'vitest';
import { ASK_MODEL } from '@/features/ask/server/model';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';

type ModelCall = Parameters<MockLanguageModelV4['doGenerate']>[0];
type ModelResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

export function reply({
  text,
  usage,
}: {
  text: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    inputTokenDetails?: {
      noCacheTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
    };
  };
}): ModelResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: undefined },
    usage: {
      inputTokens: {
        total: usage.inputTokens,
        noCache: usage.inputTokenDetails?.noCacheTokens ?? usage.inputTokens,
        cacheRead: usage.inputTokenDetails?.cacheReadTokens,
        cacheWrite: usage.inputTokenDetails?.cacheWriteTokens,
      },
      outputTokens: { total: usage.outputTokens, text: usage.outputTokens, reasoning: undefined },
    },
    warnings: [],
  };
}

export function userPrompt(call: ModelCall | undefined): string | undefined {
  const message = call?.prompt.findLast((message) => message.role === 'user');
  return message?.content.find((part) => part.type === 'text')?.text;
}

const JUDGE_MODEL = 'anthropic/claude-sonnet-4-6';
export function installEvaluationModels(
  answer: string | MockLanguageModelV4,
  grade: (prompt: string) => Parameters<typeof reply>[0],
) {
  const feature =
    typeof answer === 'string'
      ? streamingModel([
          ...textChunks(answer),
          finishWith('stop', 'stop', { inputTokens: 3000, outputTokens: 100 }),
        ])
      : answer;
  const judge = new MockLanguageModelV4({
    modelId: JUDGE_MODEL,
    doGenerate: async (call) => {
      const prompt = userPrompt(call);
      if (!prompt) throw new Error('Missing evaluation prompt');
      return reply(grade(prompt));
    },
  });
  const provider = new MockProviderV4({
    languageModels: { [ASK_MODEL]: feature, [JUDGE_MODEL]: judge },
  });
  const resolveModel = vi.spyOn(provider, 'languageModel');
  vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', provider);
  return { feature, judge, resolveModel };
}
