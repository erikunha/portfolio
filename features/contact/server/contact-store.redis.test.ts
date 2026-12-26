import { inject, vi } from 'vitest';
import { redisCommand, redisCommands, upstashRestBridge } from '@/tests/redis/redis-bridge';
import { type ContactStore, describeContactStorageContract } from './contact-store.contract';

const url = new URL('/1', inject('redisTestUrl')).href;

const FAKE_UPSTASH_URL = 'https://contact-store-redis.upstash.invalid';
const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const INITIAL_ATTEMPTS = '0';
const FIRST_RECEIVED_MS = Date.parse('2026-10-24T02:00:00.000Z');
const messageKey = (msgId: string) => `contact:msg:${msgId}`;

const stored = (receivedAt: string) =>
  JSON.stringify({ name: 'Visitor', email: 'visitor@example.com', message: 'Hello', receivedAt });

describeContactStorageContract('a real Redis 7', async () => {
  await redisCommand(url, 'FLUSHDB');
  const bridge = upstashRestBridge(url);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', FAKE_UPSTASH_URL);
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'synthetic-token');
  vi.stubEnv('UPSTASH_DISABLE_TELEMETRY', '1');
  vi.stubGlobal('fetch', vi.fn(bridge.fetch));
  const outbox = await import('./outbox');
  const store: ContactStore = {
    saveMessage: outbox.saveContactMessage,
    discardUnlessPending: outbox.discardContactMessageUnlessPending,
    enqueue: outbox.enqueueContact,
    requeueIfPending: outbox.requeuePendingContact,
    getPendingIds: outbox.getPendingContactIds,
    getMessage: outbox.getContactMessage,
    getQueuedAt: outbox.getContactQueuedAt,
    getFailures: outbox.getContactFailures,
    recordFailure: outbox.recordContactFailure,
    giveUp: outbox.giveUpContact,
    dropOrphan: outbox.dropOrphanContact,
    removePending: outbox.removePendingContact,
    countGiveUps: outbox.countContactGiveUps,
  };
  return {
    store,
    forgetMessage: async (msgId) => {
      await redisCommand(url, 'DEL', messageKey(msgId));
    },
    seedOutbox: async (count) => {
      const commands: string[][] = [];
      for (let index = 0; index < count; index++) {
        const msgId = `seeded-${index}`;
        const score = FIRST_RECEIVED_MS + index;
        commands.push(
          ['SET', messageKey(msgId), stored(new Date(score).toISOString())],
          ['ZADD', OUTBOX_KEY, String(score), msgId],
          ['HSET', ATTEMPTS_KEY, msgId, INITIAL_ATTEMPTS],
        );
      }
      await redisCommands(url, commands);
    },
    close: async () => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      await redisCommand(url, 'FLUSHDB');
    },
  };
});
