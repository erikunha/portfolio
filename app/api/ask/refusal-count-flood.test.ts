import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const REPEATS = 100;

const limit = vi.fn();

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = limit;
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

let logs: LogSpy;

beforeEach(async () => {
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  logs = spyOnLog();
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function ask(): Promise<number> {
  const { POST } = await import('@/app/api/ask/route');
  return (await POST(askRequest({ question: 'hi' }))).status;
}

describe('/api/ask flood from a blocked caller', () => {
  it('counts the first refusal only, while every refusal is answered 429 and logged', async () => {
    limit.mockResolvedValueOnce({ success: false });
    limit.mockResolvedValue({ success: false, reason: 'cacheBlock' });

    const statuses: number[] = [];
    for (let request = 0; request <= REPEATS; request += 1) statuses.push(await ask());
    await new Promise((resolve) => setImmediate(resolve));

    expect(statuses).toEqual(Array.from({ length: REPEATS + 1 }, () => 429));
    expect(redis.callsOf('incr')).toHaveLength(1);
    expect(logs.info.mock.calls.filter(([message]) => message === 'ask refused')).toHaveLength(
      REPEATS + 1,
    );
  });
});
