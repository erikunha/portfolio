import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const MESSAGE_KEY = 'contact:msg:message-id';
const MESSAGE_ID = 'message-id';
const stored = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Private message',
  receivedAt: '2026-10-24T02:00:00.000Z',
  ipHash: 'hash',
};

describe('contact outbox', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
  });

  afterEach(() => vi.restoreAllMocks());

  it('reads all pending ids from the sorted set in ascending receivedAt order', async () => {
    await redis.zadd(OUTBOX_KEY, { member: 'newer', score: 2 });
    await redis.zadd(OUTBOX_KEY, { member: 'older', score: 1 });
    const { getPendingContactIds } = await import('./outbox');
    expect(await getPendingContactIds()).toEqual(['older', 'newer']);
  });

  it('reads stored message objects through the Redis automatic JSON decoder', async () => {
    await redis.set(MESSAGE_KEY, JSON.stringify(stored));
    const { getContactMessage } = await import('./outbox');
    expect(await getContactMessage(MESSAGE_ID)).toEqual(stored);
  });

  it('defaults a missing retry counter to zero and increments atomically', async () => {
    const { getContactAttempts, incrementContactAttempts } = await import('./outbox');
    expect(await getContactAttempts(MESSAGE_ID)).toBe(0);
    const attempts = await Promise.all([
      incrementContactAttempts(MESSAGE_ID),
      incrementContactAttempts(MESSAGE_ID),
    ]);
    expect(attempts.sort((a, b) => a - b)).toEqual([1, 2]);
    expect(await redis.hget(ATTEMPTS_KEY, MESSAGE_ID)).toBe(2);
    expect(redis.callsOf('hincrby').map(({ args }) => args)).toEqual([
      [ATTEMPTS_KEY, MESSAGE_ID, 1],
      [ATTEMPTS_KEY, MESSAGE_ID, 1],
    ]);
  });

  it('removes only pending membership and attempt count, preserving the audit message', async () => {
    await redis.set(MESSAGE_KEY, JSON.stringify(stored));
    await redis.zadd(
      OUTBOX_KEY,
      { member: MESSAGE_ID, score: 1 },
      { member: 'other-id', score: 2 },
    );
    await redis.hset(ATTEMPTS_KEY, { [MESSAGE_ID]: 2, 'other-id': 3 });
    const multi = vi.spyOn(redis, 'multi');
    const { removePendingContact } = await import('./outbox');
    await removePendingContact(MESSAGE_ID);
    expect(multi).toHaveBeenCalledOnce();
    expect(await redis.zrange(OUTBOX_KEY, 0, -1)).toEqual(['other-id']);
    expect(await redis.hgetall(ATTEMPTS_KEY)).toEqual({ 'other-id': 3 });
    expect(await redis.get(MESSAGE_KEY)).toEqual(stored);
  });
});
