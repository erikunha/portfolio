import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_RESERVED_INPUT_TOKENS } from '@/features/ask/server/input-reservation';
import { askBudgetCost } from '@/features/ask/server/usage';
import type { StreamPart } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { GOLDEN_FRAMES } from '@/features/ask/testing/golden-frames';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  return {
    ASK_MODEL: new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream<StreamPart>({
          pull(controller) {
            controller.error(new Error('socket hang up'));
          },
        }),
      }),
    }),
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

describe('/api/ask records why an errored run errored', () => {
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

  it('names a stream that throws as stream-error', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));
    expect(res.status).toBe(200);
    expect(await readBody(res)).toBe(GOLDEN_FRAMES.upstreamFailure.body);

    const day = new Date().toISOString().slice(0, 10);
    let record: unknown;
    await vi.waitFor(async () => {
      record = await redis.get(`ask:log:${day}:${res.headers.get('X-Request-Id') ?? ''}`);
      expect(record).toBeTruthy();
    });
    expect(record).toMatchObject({ status: 'errored', reason: 'stream-error', answer: '' });
    const expected = askBudgetCost({
      billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
    });
    expect(await redis.get(`ask:spend:${day.slice(0, 7)}`)).toBe(expected);
    expect(await redis.get(`ask:spend:day:${day}`)).toBe(expected);
  });
});
