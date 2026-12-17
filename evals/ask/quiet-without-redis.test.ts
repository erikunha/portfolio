// @vitest-environment node

import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';

const streamTextMock = vi.fn(() => ({
  textStream: (async function* () {
    yield 'Erik builds web applications.';
  })(),
  usage: Promise.resolve({ inputTokens: 120, outputTokens: 80 }),
}));

vi.mock('ai', () => ({ streamText: streamTextMock }));
vi.mock('@/lib/env', () => ({ env: { ASK_ENABLED: 'true' } }));
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: vi.fn(async () => 'test-ip-hash') }));
vi.mock('@/lib/log/log', async () =>
  (await import('@/features/ask/testing/ask-route')).logModule(),
);

const RUN_REQUESTS = 6;
const SETTLE_MS = 50;
const REDIS_ENV_NAMES = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
];

function variantRequest(index: number): NextRequest {
  return askRequest(
    { question: `What does Erik build, variant ${index}?` },
    { headers: { 'x-forwarded-for': `10.0.0.${index + 1}` } },
  );
}

describe('ask route under the eval harness with Redis not configured', () => {
  beforeEach(() => {
    for (const name of REDIS_ENV_NAMES) vi.stubEnv(name, '');
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('answers every item with 200, logs no error and warns at most once', async () => {
    const { createEvalBudgetStore } = await import('@/evals/ask/budget-store');
    const { setBudgetStore } = await import('@/features/ask/server/budget');
    setBudgetStore(createEvalBudgetStore(RUN_REQUESTS));
    const { log } = await import('@/lib/log/log');
    const { POST } = await import('@/app/api/ask/route');

    for (let i = 0; i < RUN_REQUESTS; i += 1) {
      const response = await POST(variantRequest(i));
      expect(response.status).toBe(200);
      await response.text();
    }
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    expect(streamTextMock).toHaveBeenCalledTimes(RUN_REQUESTS);
    expect(log.error).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Redis is not configured'));
  });
});
