import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const AUTOMATED_DAILY_CAP = 40;
const AUTOMATED_BURST = 6;

const MEASURED = { path: '/', vw: 1280, metrics: [{ name: 'CLS', value: 0.01 }] };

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

describe('automated load counts have their own daily caps', () => {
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

  it('stores a human beacon from the same address after automated loads exhausted their cap', async () => {
    await redis.set(dailyKey('auto:ipday', await hashIp(IP)), AUTOMATED_DAILY_CAP - 2);
    for (let load = 0; load < AUTOMATED_BURST; load += 1) {
      expect((await call({ automated: true })).status).toBe(200);
    }
    expect(await redis.hget(dayKey(), 'excluded')).toBe(2);

    const res = await call(MEASURED);

    expect(res.status).toBe(200);
    expect(await redis.lrange(weekKey(), 0, -1)).toHaveLength(1);
  });

  it('spends no human daily budget on an automated load', async () => {
    await call({ automated: true });
    const ipHash = await hashIp(IP);
    expect(await redis.get(dailyKey('ipday', ipHash))).toBeNull();
    expect(await redis.get(dailyKey('day', 'global'))).toBeNull();
    expect(await redis.get(dailyKey('auto:ipday', ipHash))).toBe(1);
    expect(await redis.get(dailyKey('auto:day', 'global'))).toBe(1);
  });
});
