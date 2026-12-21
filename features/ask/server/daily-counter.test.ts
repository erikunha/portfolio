import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

describe('incrementDailyCounter', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds to the counter named prefix, UTC day and key, with a month TTL set once', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-07T10:00:00Z') });
    const { incrementDailyCounter, MONTH_TTL_S } = await import('./daily-counter');
    await incrementDailyCounter('ask:guard', 'leak', new Date('2026-11-07T10:00:00Z'));
    vi.advanceTimersByTime(1000);
    await incrementDailyCounter('ask:guard', 'leak', new Date('2026-11-07T10:00:01Z'));

    expect(await redis.get('ask:guard:2026-11-07:leak')).toBe(2);
    expect(await redis.ttl('ask:guard:2026-11-07:leak')).toBe(MONTH_TTL_S - 1);
    expect(MONTH_TTL_S).toBe(2_764_800);
  });

  it('keys by the UTC day, not the local day', async () => {
    const { incrementDailyCounter } = await import('./daily-counter');
    await incrementDailyCounter('ask:refused', 'x', new Date('2026-11-07T23:59:59.999Z'));
    expect(await redis.get('ask:refused:2026-11-07:x')).toBe(1);
  });

  it('lets a Redis failure reach the caller, which owns the log line', async () => {
    redis.failWith(new Error('Redis unavailable'));
    const { incrementDailyCounter } = await import('./daily-counter');
    await expect(incrementDailyCounter('ask:guard', 'leak')).rejects.toThrow('Redis unavailable');
  });
});
