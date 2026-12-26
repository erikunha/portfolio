import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDigestDay } from '@/features/errors/server/digest-store';
import { getErrorLogDailyLimit } from '@/lib/rate-limit/rate-limit';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';
import { POST } from './route';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const DAY = '2026-12-04';
const NEXT_DAY = '2026-12-05';

const report = () =>
  POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level: 'error', message: 'TypeError: x' }),
    }),
  );

const judgeThenPassMidnight = (success: boolean) =>
  vi.spyOn(getErrorLogDailyLimit(), 'limit').mockImplementation(async () => {
    vi.setSystemTime(new Date(`${NEXT_DAY}T00:00:00.100Z`));
    return { success };
  });

beforeEach(async () => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DAY}T23:59:59.900Z`));
  spyOnLog();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('POST /api/log across midnight', () => {
  it('marks the client cap on the day the limiter judged', async () => {
    judgeThenPassMidnight(false);

    await report();

    expect(await redis.get(`errcap:${DAY}`)).toBe(1);
    expect(await redis.get(`errcap:${NEXT_DAY}`)).toBeNull();
  });

  it('files the record under the day the limiter judged', async () => {
    judgeThenPassMidnight(true);

    await report();

    expect((await readDigestDay(DAY)).totals).toHaveLength(1);
    expect((await readDigestDay(NEXT_DAY)).totals).toEqual([]);
  });
});
