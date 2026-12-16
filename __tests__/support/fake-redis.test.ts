import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRedis, sharedFakeRedis } from '@/tests/support/fake-redis';
import { describeRedisContract } from '@/tests/support/redis-contract';

const TTL_S = 10;
const MS_PER_SECOND = 1000;

describeRedisContract('FakeRedis', async () => {
  const client = new FakeRedis();
  return { client, flush: async () => client.flushall() };
});

describe('FakeRedis beyond the contract', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops a key when its TTL runs out on the test clock', async () => {
    vi.useFakeTimers();
    const redis = new FakeRedis();
    await redis.set('k', 'v', { ex: TTL_S });
    vi.advanceTimersByTime(TTL_S * MS_PER_SECOND - 1);
    expect(await redis.get('k')).toBe('v');
    vi.advanceTimersByTime(1);
    expect(await redis.get('k')).toBeNull();
  });

  it('reads the test clock even when it was built before the fake timers started', async () => {
    await sharedFakeRedis.flushall();
    vi.useFakeTimers();
    await sharedFakeRedis.set('k', 'v', { ex: TTL_S });
    vi.advanceTimersByTime(TTL_S * MS_PER_SECOND);
    expect(await sharedFakeRedis.get('k')).toBeNull();
  });

  it('fails every command and pipeline with the injected error until it recovers', async () => {
    const redis = new FakeRedis();
    const down = new Error('Redis unavailable');
    redis.failWith(down);
    await expect(redis.get('k')).rejects.toBe(down);
    await expect(redis.pipeline().incr('k').exec()).rejects.toBe(down);
    redis.recover();
    expect(await redis.incr('k')).toBe(1);
  });
});
