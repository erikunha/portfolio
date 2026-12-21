import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBudgetKey, getDailyBudgetKey } from '@/features/ask/server/budget';
import { askBudgetCost } from '@/features/ask/server/usage';
import { streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const upstream = vi.hoisted(() => ({ current: undefined as unknown as MockLanguageModelV4 }));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4: Model } = await import('ai/test');
  return {
    ASK_MODEL: new Model({ doStream: async (options) => upstream.current.doStream(options) }),
  };
});
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const NO_CACHE_TOKENS = 200;
const CACHE_READ_TOKENS = 1500;
const CACHE_WRITE_TOKENS = 40;
const OUTPUT_TOKENS = 80;
const TOTAL_INPUT_TOKENS = NO_CACHE_TOKENS + CACHE_READ_TOKENS + CACHE_WRITE_TOKENS;

let logs: LogSpy;

describe('/api/ask settles the budget with the cache split of the metered usage', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('hands settleBudget the cache read and write counts so cached input is not charged at full weight', async () => {
    upstream.current = streamingModel([
      ...textChunks('Angular, React, Next.js, TypeScript.'),
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: {
            total: TOTAL_INPUT_TOKENS,
            noCache: NO_CACHE_TOKENS,
            cacheRead: CACHE_READ_TOKENS,
            cacheWrite: CACHE_WRITE_TOKENS,
          },
          outputTokens: { total: OUTPUT_TOKENS, text: OUTPUT_TOKENS, reasoning: 0 },
        },
      },
    ]);
    const expectedCost = askBudgetCost({
      billedInputTokens: TOTAL_INPUT_TOKENS,
      outputTokens: OUTPUT_TOKENS,
      cacheReadTokens: CACHE_READ_TOKENS,
      cacheWriteTokens: CACHE_WRITE_TOKENS,
    });
    const fullInputCost = askBudgetCost({
      billedInputTokens: TOTAL_INPUT_TOKENS,
      outputTokens: OUTPUT_TOKENS,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    const budgetKey = getBudgetKey();
    const dailyKey = getDailyBudgetKey();
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'What is your stack?' }));
    expect(res.status).toBe(200);
    expect(await readBody(res)).toContain('Angular, React, Next.js, TypeScript.');

    await vi.waitFor(async () => {
      expect(Number(await redis.get(budgetKey))).toBe(expectedCost);
      expect(Number(await redis.get(dailyKey))).toBe(expectedCost);
    });
    expect(Number(await redis.get(budgetKey))).toBeLessThan(fullInputCost);
  });
});
