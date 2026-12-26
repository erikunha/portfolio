import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const payload = {
  name: 'Ada',
  email: 'ada@example.com',
  message: 'hello',
  receivedAt: '2026-10-24T02:00:00.000Z',
};
const NINETY_DAYS_SECONDS = 60 * 60 * 24 * 90;

describe('contact message persistence', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
  });

  afterEach(() => vi.useRealTimers());

  it('stores the serialized payload under the message key with the retention TTL', async () => {
    const { saveContactMessage } = await import('./outbox');
    await saveContactMessage('msg-1', payload);
    expect(await redis.get('contact:msg:msg-1')).toEqual(payload);
    expect(await redis.ttl('contact:msg:msg-1')).toBe(NINETY_DAYS_SECONDS);
    expect(redis.callsOf('set')).toEqual([
      {
        command: 'set',
        args: ['contact:msg:msg-1', JSON.stringify(payload), { ex: NINETY_DAYS_SECONDS }],
      },
    ]);
  });

  it('forgets an id the retry gave up on once its message has expired', async () => {
    const { countContactGiveUps, giveUpContact } = await import('./outbox');
    await redis.zadd('contact:outbox', { score: 1, member: 'old' }, { score: 1, member: 'new' });
    vi.setSystemTime(0);
    await giveUpContact('old', 1);
    vi.setSystemTime(NINETY_DAYS_SECONDS * 1_000);
    await giveUpContact('new', 1);

    expect(await countContactGiveUps()).toBe(1);
  });

  it('propagates storage errors from save', async () => {
    const { saveContactMessage } = await import('./outbox');
    redis.failCommand('set', new Error('kv down'));
    await expect(saveContactMessage('msg-1', payload)).rejects.toThrow('kv down');
    expect(await redis.get('contact:msg:msg-1')).toBeNull();
  });
});
