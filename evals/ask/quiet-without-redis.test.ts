// @vitest-environment node

import type { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';
import type { LogSpy } from '@/tests/support/log';

const afterMock = vi.hoisted(() => vi.fn<(task: () => Promise<void>) => void>());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
vi.mock('@/features/ask/server/model', async () => {
  const { streamingModel, textChunks, finishWith } = await import(
    '@/features/ask/testing/ask-model'
  );
  return {
    ASK_MODEL: streamingModel([
      ...textChunks('Erik builds web applications.'),
      finishWith('stop', 'stop', { inputTokens: 120, outputTokens: 80 }),
    ]),
  };
});
vi.mock('@/lib/env', () => ({ env: { ASK_ENABLED: 'true' } }));

const RUN_REQUESTS = 6;
const REDIS_ENV_NAMES = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
];
let logs: LogSpy;

function variantRequest(index: number): NextRequest {
  return askRequest(
    { question: `What does Erik build, variant ${index}?` },
    { headers: { 'x-forwarded-for': `10.0.0.${index + 1}` } },
  );
}

describe('ask route under the eval harness with Redis not configured', () => {
  beforeEach(async () => {
    for (const name of REDIS_ENV_NAMES) vi.stubEnv(name, '');
    vi.clearAllMocks();
    logs = (await import('@/tests/support/log')).spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('answers every item with 200, logs no error and warns at most once', async () => {
    const { createEvalBudgetStore } = await import('@/evals/ask/budget-store');
    const { setBudgetStore } = await import('@/features/ask/server/budget');
    setBudgetStore(createEvalBudgetStore(RUN_REQUESTS));
    const { ASK_MODEL } = await import('@/features/ask/server/model');
    const model = ASK_MODEL as unknown as MockLanguageModelV4;
    const { POST } = await import('@/app/api/ask/route');

    for (let i = 0; i < RUN_REQUESTS; i += 1) {
      const response = await POST(variantRequest(i));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('Erik builds web applications.');
      expect(afterMock).toHaveBeenCalledTimes(i + 1);
      const [task] = afterMock.mock.calls[i] ?? [];
      if (!task) throw new Error('No after() callback registered');
      await task();
    }

    expect(model.doStreamCalls).toHaveLength(RUN_REQUESTS);
    expect(logs.error).not.toHaveBeenCalled();
    expect(logs.warn).toHaveBeenCalledTimes(1);
    expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('Redis is not configured'));
  });
});
