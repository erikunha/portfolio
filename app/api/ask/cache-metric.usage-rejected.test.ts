import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBudgetKey, getDailyBudgetKey } from '@/features/ask/server/budget';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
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

let logs: LogSpy;

describe('/api/ask: cache-hit accounting (STANDARDS.md Ch.7)', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('holds the reservation (no refund) when result.usage rejects', async () => {
    const answer = 'an answer was streamed';
    const chunks = textChunks(answer);
    upstream.current = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream<StreamPart>({
          pull(controller) {
            const chunk = chunks.shift();
            if (chunk) controller.enqueue(chunk);
            else controller.error(new Error('usage unavailable, stream aborted'));
          },
        }),
      }),
    });
    vi.useFakeTimers();

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'What is your stack?' }));
    expect(res.status).toBe(200);
    expect(await readBody(res)).toContain(answer);

    await vi.advanceTimersByTimeAsync(0);
    const day = new Date().toISOString().slice(0, 10);
    expect(await redis.get(`ask:log:${day}:${res.headers.get('X-Request-Id')}`)).toMatchObject({
      status: 'errored',
      answer,
    });
    expect(await redis.get(getBudgetKey())).toBe(askReservationCost(ASK_MAX_OUTPUT_TOKENS));
    expect(await redis.get(getDailyBudgetKey())).toBe(askReservationCost(ASK_MAX_OUTPUT_TOKENS));
    const completed = logs.info.mock.calls.find((call) => call[0] === 'ask completed');
    expect(completed?.[1]).toMatchObject({ usageResolved: false });
  });
});
