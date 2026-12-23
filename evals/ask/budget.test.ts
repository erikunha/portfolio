// @vitest-environment node

import { type MockLanguageModelV4, MockProviderV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_MODEL } from '@/features/ask/server/model';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import type { LogSpy } from '@/tests/support/log';

const afterMock = vi.hoisted(() => vi.fn<(task: () => Promise<void>) => void>());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));

const UNREACHABLE = 'Failed to parse URL from /pipeline';
const redisCall = vi.fn(async (): Promise<never> => {
  throw new Error(UNREACHABLE);
});

vi.mock('@upstash/redis', () => ({
  Redis: {
    fromEnv: () => ({
      get: redisCall,
      set: redisCall,
      decrby: redisCall,
      pipeline: () => ({ incrby: vi.fn(), expire: vi.fn(), exec: redisCall }),
    }),
  },
}));
vi.mock('@upstash/ratelimit', () => {
  function Ratelimit() {
    return { limit: redisCall };
  }
  Ratelimit.slidingWindow = () => ({});
  return { Ratelimit };
});

const RUN_REQUESTS = 4;
const BUDGET_EXHAUSTED = 503;
const ANSWER = 'Erik builds web applications.';
let model: MockLanguageModelV4;
let logs: LogSpy;

function variantRequest(index: number): NextRequest {
  return askRequest(
    { question: `What does Erik build, variant ${index}?` },
    { headers: { 'x-forwarded-for': `10.0.0.${index + 1}` } },
  );
}

describe('ask route under the eval harness budget store', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.resetModules();
    vi.clearAllMocks();
    logs = (await import('@/tests/support/log')).spyOnLog();
    model = streamingModel([
      ...textChunks(ANSWER),
      finishWith('stop', 'stop', { inputTokens: 120, outputTokens: 80 }),
    ]);
    vi.stubGlobal(
      'AI_SDK_DEFAULT_PROVIDER',
      new MockProviderV4({ languageModels: { [ASK_MODEL]: model } }),
    );
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('rejects every request with 503 when Redis is unreachable and no store is installed', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const response = await POST(variantRequest(0));
    expect(response.status).toBe(BUDGET_EXHAUSTED);
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it('answers a full corpus-sized run with Redis unreachable', async () => {
    const { createEvalBudgetStore } = await import('@/evals/ask/budget-store');
    const { setBudgetStore } = await import('@/features/ask/server/budget');
    setBudgetStore(createEvalBudgetStore(RUN_REQUESTS));
    const { POST } = await import('@/app/api/ask/route');

    for (let i = 0; i < RUN_REQUESTS; i += 1) {
      const response = await POST(variantRequest(i));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(ANSWER);
      expect(afterMock).toHaveBeenCalledTimes(i + 1);
      const [task] = afterMock.mock.calls[i] ?? [];
      if (!task) throw new Error('No after() callback registered');
      await task();
    }
    expect(model.doStreamCalls).toHaveLength(RUN_REQUESTS);
  });

  it('holds the run bound against the route reservation even when no completion settles', async () => {
    const { createEvalBudgetStore } = await import('@/evals/ask/budget-store');
    const { setBudgetStore } = await import('@/features/ask/server/budget');
    setBudgetStore(createEvalBudgetStore(RUN_REQUESTS));
    const { POST } = await import('@/app/api/ask/route');

    for (let i = 0; i < RUN_REQUESTS; i += 1) {
      const response = await POST(variantRequest(i));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(ANSWER);
      expect(afterMock).toHaveBeenCalledTimes(i + 1);
    }
    const over = await POST(variantRequest(RUN_REQUESTS));
    expect(over.status).toBe(BUDGET_EXHAUSTED);
    expect(model.doStreamCalls).toHaveLength(RUN_REQUESTS);
  });
});
