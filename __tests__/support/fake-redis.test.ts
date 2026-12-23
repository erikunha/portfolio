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

  it('fails only the named command until it recovers', async () => {
    const redis = new FakeRedis();
    const down = new Error('INCR unavailable');
    redis.failCommand('incr', down);
    await expect(redis.incr('k')).rejects.toBe(down);
    await expect(redis.pipeline().incr('k').exec()).rejects.toBe(down);
    await expect(redis.set('k', 'v')).resolves.toBe('OK');
    expect(await redis.get('k')).toBe('v');
    redis.recover();
    expect(await redis.incr('n')).toBe(1);
  });

  it('keeps a command fault apart from the other commands that share its implementation', async () => {
    const redis = new FakeRedis();
    redis.failCommand('decrby', new Error('DECRBY unavailable'));
    expect(await redis.incrby('k', 2)).toBe(2);
    await expect(redis.decrby('k', 1)).rejects.toThrow('DECRBY unavailable');
  });

  it('lets a failure of every command win over a quiet command fault', async () => {
    const redis = new FakeRedis();
    const all = new Error('Redis unavailable');
    redis.failCommand('get', new Error('GET unavailable'));
    redis.failWith(all);
    await expect(redis.get('k')).rejects.toBe(all);
  });
});
