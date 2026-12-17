import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  streamText,
}));
vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule(),
);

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
    streamText.mockReturnValueOnce({
      textStream: {
        [Symbol.asyncIterator]() {
          return { next: () => Promise.reject(new Error('socket hang up')) };
        },
      },
      usage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }),
    });

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));
    await readBody(res);

    const day = new Date().toISOString().slice(0, 10);
    let record: unknown;
    await vi.waitFor(async () => {
      record = await redis.get(`ask:log:${day}:${res.headers.get('X-Request-Id') ?? ''}`);
      expect(record).toBeTruthy();
    });
    expect(record).toMatchObject({ status: 'errored', reason: 'stream-error' });
  });
});
