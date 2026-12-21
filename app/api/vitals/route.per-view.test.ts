import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { log } from '@/lib/log/log';
import { isoWeek, utcDay } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const IP = '203.0.113.7';
const dayKey = () => `vitals:day:${utcDay(new Date())}`;
const weekKey = () => `vitals:${isoWeek(new Date())}`;
let nextTime = Date.parse('2026-12-01T12:00:00Z');
const METRICS = [{ name: 'CLS', value: 0.01 }];

async function call(body: unknown) {
  const { POST } = await import('@/app/api/vitals/route');
  return POST(
    new NextRequest('http://localhost/api/vitals', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': IP },
    }),
  );
}

describe('kept counts page views, not beacons', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(nextTime));
    nextTime += 2 * 86_400_000;
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('counts one kept load for the first beacon of a page view and none for a later one', async () => {
    await call({ path: '/', vw: 1280, firstOfView: true, metrics: METRICS });
    await call({
      path: '/',
      vw: 1280,
      metrics: [{ name: 'INP', value: 40, inputDelay: 1, processing: 30, presentation: 9 }],
    });

    expect(await redis.lrange(weekKey(), 0, -1)).toHaveLength(2);
    expect(await redis.hget(dayKey(), 'kept')).toBe(1);
  });

  it('answers 400 for a firstOfView flag that is not true', async () => {
    const res = await call({ path: '/', vw: 1280, firstOfView: 'yes', metrics: METRICS });

    expect(res.status).toBe(400);
    expect(await redis.exists(dayKey(), weekKey())).toBe(0);
  });
});

describe('a failed automated count never fails the automated client', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(nextTime));
    nextTime += 2 * 86_400_000;
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('answers ok and logs the error when the excluded count write fails', async () => {
    redis.failCommand('hincrby', new Error('redis down'));
    const res = await call({ automated: true });

    expect(res.status).toBe(200);
    expect(log.error).toHaveBeenCalledWith(
      'vitals automated load count failed',
      expect.objectContaining({ err: expect.any(Error) }),
    );
  });

  it('still answers 503 when a human record write fails', async () => {
    redis.failCommand('lpush', new Error('redis down'));
    const res = await call({ path: '/', vw: 1280, firstOfView: true, metrics: METRICS });

    expect(res.status).toBe(503);
  });
});
