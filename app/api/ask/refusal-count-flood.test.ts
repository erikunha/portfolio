import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const REPEATS = 100;
const HOURLY_LIMIT = 8;
const HOUR_MS = 3_600_000;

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
let clients = 0;

beforeEach(async () => {
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  logs = spyOnLog();
  limit.mockReset();
  clients += 1;
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function ask(body: object = { question: 'hi' }): Promise<number> {
  const { POST } = await import('@/app/api/ask/route');
  const headers = { 'x-forwarded-for': `192.0.2.${clients}` };
  return (await POST(askRequest(body, { headers }))).status;
}

const refusedLines = () => logs.info.mock.calls.filter(([message]) => message === 'ask refused');

describe('/api/ask flood from a blocked caller', () => {
  it('counts one refusal while the shared limiter is down', async () => {
    limit.mockRejectedValue(new Error('store unavailable'));

    const statuses: number[] = [];
    for (let request = 0; request < REPEATS; request += 1) statuses.push(await ask({}));
    await new Promise((resolve) => setImmediate(resolve));

    expect(statuses.filter((status) => status === 429)).toHaveLength(REPEATS - HOURLY_LIMIT);
    expect(redis.callsOf('incr')).toHaveLength(1);
    expect(refusedLines()).toHaveLength(REPEATS - HOURLY_LIMIT);
  });

  it('counts the first refusal only, while every refusal is answered 429 and logged', async () => {
    const reset = Date.now() + HOUR_MS;
    limit.mockResolvedValueOnce({ success: false, reset });
    limit.mockResolvedValue({ success: false, reset, reason: 'cacheBlock' });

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
