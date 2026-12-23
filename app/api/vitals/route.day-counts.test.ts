import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as redisModule from '@/lib/redis/redis';
import { hashIp } from '@/lib/server/ip-hash';
import { isoWeek, utcDay } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const IP = '203.0.113.7';
const dayKey = () => `vitals:day:${utcDay(new Date())}`;
const weekKey = () => `vitals:${isoWeek(new Date())}`;
const dailyKey = (prefix: string, subject: string) =>
  `rl:vitals:${prefix}:${subject}:${Math.floor(Date.now() / 86_400_000)}`;
let nextTime = Date.parse('2026-12-01T12:00:00Z');
const TTL_S = 21 * 24 * 3600;
const AUTOMATED = { automated: true };
const MEASURED = {
  path: '/',
  vw: 1280,
  firstOfView: true,
  metrics: [{ name: 'CLS', value: 0.01 }],
};

function post(body: unknown) {
  return new NextRequest('http://localhost/api/vitals', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': IP },
  });
}

async function call(body: unknown) {
  const { POST } = await import('@/app/api/vitals/route');
  return POST(post(body));
}

describe('POST /api/vitals counts kept and excluded loads per day', () => {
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

  it('increments the excluded counter of the day for a count-only automated beacon and stores no record', async () => {
    const res = await call(AUTOMATED);

    expect(res.status).toBe(200);
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
    expect(await redis.hget(dayKey(), 'excluded')).toBe(1);
    expect(await redis.ttl(dayKey())).toBe(TTL_S);
  });

  it('increments the kept counter of the day beside the records of a measured beacon', async () => {
    await call(MEASURED);

    expect(await redis.lrange(weekKey(), 0, -1)).toHaveLength(1);
    expect(await redis.hget(dayKey(), 'kept')).toBe(1);
    expect(await redis.ttl(dayKey())).toBe(TTL_S);
  });

  it.each([
    ['automated per-IP daily', async () => redis.set(dailyKey('auto:ipday', await hashIp(IP)), 40)],
    ['automated global daily', () => redis.set(dailyKey('auto:day', 'global'), 5000)],
  ])('counts nothing past the %s cap', async (_label, trip) => {
    await trip();

    const res = await call(AUTOMATED);

    expect(res.status).toBe(200);
    expect(await redis.exists(dayKey(), weekKey())).toBe(0);
  });

  it('answers ok and counts nothing without Redis credentials', async () => {
    vi.spyOn(redisModule, 'hasRedisCredentials').mockReturnValue(false);

    const res = await call(AUTOMATED);

    expect(res.status).toBe(200);
    expect(await redis.exists(dayKey(), weekKey())).toBe(0);
    expect(await redis.get(dailyKey('auto:ipday', await hashIp(IP)))).toBeNull();
  });

  it.each([
    ['automated false', { automated: false }],
    ['a user agent beside the flag', { automated: true, userAgent: 'HeadlessChrome' }],
    ['metrics beside the flag', { automated: true, metrics: MEASURED.metrics }],
  ])('answers 400 and counts nothing for %s', async (_label, body) => {
    const res = await call(body);

    expect(res.status).toBe(400);
    expect(await redis.exists(dayKey(), weekKey())).toBe(0);
  });
});
