import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const COUNTER_TTL_S = 2_764_800;

describe('countAskGuardFinding', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
  });

  it('adds to one counter per day and finding kind, with a TTL set once', async () => {
    const { countAskGuardFinding } = await import('./guard-count');
    await countAskGuardFinding('leak', new Date('2026-11-07T10:00:00Z'));

    expect(await redis.get('ask:guard:2026-11-07:leak')).toBe(1);
    expect(await redis.ttl('ask:guard:2026-11-07:leak')).toBe(COUNTER_TTL_S);
  });

  it('warns instead of logging an error when Redis is not configured', async () => {
    const { RedisNotConfiguredError } = await import('@/lib/redis/redis');
    redis.failWith(new RedisNotConfiguredError());
    const { countAskGuardFinding } = await import('./guard-count');
    await expect(countAskGuardFinding('leak')).resolves.toBeUndefined();
    expect(logs.error).not.toHaveBeenCalled();
    expect(logs.warn).toHaveBeenCalledTimes(1);
  });

  it('logs and carries on when Redis is down', async () => {
    redis.failWith(new Error('Redis unavailable'));
    const { countAskGuardFinding } = await import('./guard-count');
    await expect(countAskGuardFinding('length')).resolves.toBeUndefined();
    expect(logs.error).toHaveBeenCalled();
  });

  it('logs the failure as name and message only, never the raw error object', async () => {
    const failure = Object.assign(new Error('Redis unavailable'), {
      command: ['SET', 'ask:log', 'canary-question-9d2c'],
    });
    redis.failWith(failure);
    const { countAskGuardFinding } = await import('./guard-count');
    await countAskGuardFinding('leak');

    expect(
      logs.error,
      'a client error can carry the command it sent; serialising it writes request data to the log drain',
    ).toHaveBeenCalledWith('ask guard counter write failed', {
      kind: 'leak',
      error: { name: 'Error', message: 'Redis unavailable' },
    });
  });
});
