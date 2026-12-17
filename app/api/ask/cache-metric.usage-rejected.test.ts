import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { streamTextResult } from '@/__tests__/helpers/modules';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  streamText,
}));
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
  });

  it('holds the reservation (no refund) when result.usage rejects', async () => {
    const rejectingUsage = Promise.reject(new Error('usage unavailable, stream aborted'));
    rejectingUsage.catch(() => undefined);
    streamText.mockReturnValue(
      streamTextResult({ text: 'an answer was streamed', usage: rejectingUsage }),
    );

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'What is your stack?' }));
    expect(res.status).toBe(200);
    expect(await readBody(res)).toContain('an answer was streamed');

    await vi.waitFor(() =>
      expect(logs.info.mock.calls.some((call) => call[0] === 'ask completed')).toBe(true),
    );
    const month = new Date().toISOString().slice(0, 7);
    expect(
      Number(await redis.get(`ask:spend:${month}`)),
      'the reservation stays charged when no usage arrived',
    ).toBeGreaterThan(0);
    const completed = logs.info.mock.calls.find((call) => call[0] === 'ask completed');
    expect(completed?.[1]).toMatchObject({ usageResolved: false });
  });
});
