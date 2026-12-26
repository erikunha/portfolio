import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import * as outbox from './outbox';
import { retryPendingContacts } from './retry';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const NOW_MS = Date.parse('2026-12-23T04:00:00.000Z');
const EXPIRED_AT = '2026-12-22T03:00:00.000Z';
const NINETY_DAYS_SECONDS = 7_776_000;
const MSG_ID = 'message-id';

const retry = () =>
  retryPendingContacts(() => NOW_MS, {
    requestId: 'give-up-run',
    getPendingIds: outbox.getPendingContactIds,
    getQueuedAt: outbox.getContactQueuedAt,
    getMessage: outbox.getContactMessage,
    getFailures: outbox.getContactFailures,
    recordFailure: outbox.recordContactFailure,
    giveUp: outbox.giveUpContact,
    dropOrphan: outbox.dropOrphanContact,
    removePending: outbox.removePendingContact,
    deliver: vi.fn(async () => true),
    log: { warn: vi.fn(), error: vi.fn() },
  });

async function queueExpired(): Promise<void> {
  await outbox.saveContactMessage(MSG_ID, {
    name: 'Visitor',
    email: 'visitor@example.com',
    message: 'Hello',
    receivedAt: EXPIRED_AT,
  });
  await redis.zadd('contact:outbox', { score: Date.parse(EXPIRED_AT), member: MSG_ID });
  await redis.hset('contact:outbox:attempts', { [MSG_ID]: 1 });
}

describe('contact give-up record', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_MS);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token-for-tests');
    redis.recover();
    await redis.flushall();
    await queueExpired();
    redis.clearCalls();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('records the give-up in the same script that removes the message', async () => {
    await retry();

    expect(redis.callsOf('eval')).toHaveLength(1);
    expect(redis.callsOf('zrem')).toHaveLength(0);
    expect(await outbox.countContactGiveUps()).toBe(1);
    expect(await redis.zscore('contact:outbox', MSG_ID)).toBeNull();
  });

  it('keeps the record for as long as the message is kept, and no longer', async () => {
    await retry();

    vi.setSystemTime(NOW_MS + (NINETY_DAYS_SECONDS - 1) * 1000);
    expect(await outbox.countContactGiveUps()).toBe(1);
    vi.setSystemTime(NOW_MS + NINETY_DAYS_SECONDS * 1000);
    expect(await outbox.countContactGiveUps()).toBe(0);
  });

  it('counts a message once when two overlapping runs both give up on it', async () => {
    await Promise.all([retry(), retry()]);

    expect(await outbox.countContactGiveUps()).toBe(1);
  });

  it('forgets the give-up of a message that is erased afterwards', async () => {
    await retry();

    await outbox.removePendingContact(MSG_ID);

    expect(await outbox.countContactGiveUps()).toBe(0);
  });
});
