import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import {
  RespError,
  redisCommand,
  redisCommands,
  upstashRestBridge,
} from '@/tests/redis/redis-bridge';

const url = new URL('/2', inject('redisTestUrl')).href;

const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const messageKey = (msgId: string) => `contact:msg:${msgId}`;
const FAKE_UPSTASH_URL = 'https://outbox-redis.upstash.invalid';
const OUTBOX_CAP = 200;
const RECEIVED_AT = '2026-10-24T02:00:00.000Z';
const LATER_RECEIVED_AT = '2026-10-24T03:00:00.000Z';
const RECEIVED_AT_SCORE = String(Date.parse(RECEIVED_AT));
const INITIAL_ATTEMPTS = '0';
const SEEDED_ATTEMPTS = '1';
const SEEDED_FAILURES = '2';
const GAVE_UP_KEY = 'contact:outbox:gave-up';
const PARALLEL_WRITERS = 20;
const SLOTS_LEFT = 2;
const EVAL_FIXED_ARGS = 3;
const SCORE_ARG = 1;
const CAP_ARG = 2;
const NOT_A_NUMBER = 'not-a-number';
const PENDING_ID = 'pending-id';
const LOST_ID = 'lost-id';
const LIFE_LEFT_MS = 60_000;
const SLACK_MS = 60_000;

const stored = (receivedAt: string) =>
  JSON.stringify({ name: 'Visitor', email: 'visitor@example.com', message: 'Hello', receivedAt });

let bridge = upstashRestBridge(url);

async function outbox() {
  return import('./outbox');
}

async function storeMessage(msgId: string, receivedAt = RECEIVED_AT) {
  await redisCommand(url, 'SET', messageKey(msgId), stored(receivedAt));
}

async function seedPending(count: number) {
  const commands: string[][] = [];
  for (let index = 0; index < count; index++) {
    const msgId = `queued-${index}`;
    commands.push(
      ['SET', messageKey(msgId), stored(RECEIVED_AT)],
      ['ZADD', OUTBOX_KEY, String(index), msgId],
      ['HSET', ATTEMPTS_KEY, msgId, SEEDED_ATTEMPTS],
    );
  }
  if (commands.length > 0) await redisCommands(url, commands);
}

const pendingCount = async () => Number(await redisCommand(url, 'ZCARD', OUTBOX_KEY));
const counterCount = async () => Number(await redisCommand(url, 'HLEN', ATTEMPTS_KEY));
const scoreOf = (msgId: string) => redisCommand(url, 'ZSCORE', OUTBOX_KEY, msgId);
const attemptsOf = (msgId: string) => redisCommand(url, 'HGET', ATTEMPTS_KEY, msgId);
const messageExists = async (msgId: string) =>
  Number(await redisCommand(url, 'EXISTS', messageKey(msgId))) === 1;

function admissionCommand(): string[] {
  const command = bridge.sent().find(([name]) => name?.toLowerCase() === 'eval');
  if (!command) throw new Error('the admission never reached Redis as an EVAL');
  return command;
}

function withArg(command: string[], argIndex: number, value: string): string[] {
  const keyCount = Number(command[2]);
  const position = EVAL_FIXED_ARGS + keyCount + argIndex;
  return command.map((part, index) => (index === position ? value : part));
}

describe('contact outbox scripts on a real Redis 7', () => {
  beforeEach(async () => {
    await redisCommand(url, 'FLUSHDB');
    bridge = upstashRestBridge(url);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', FAKE_UPSTASH_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'synthetic-token');
    vi.stubEnv('UPSTASH_DISABLE_TELEMETRY', '1');
    vi.stubGlobal('fetch', vi.fn(bridge.fetch));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  afterAll(async () => {
    await redisCommand(url, 'FLUSHDB');
  });

  describe('admission', () => {
    it('admits exactly one of twenty parallel new ids when one slot is left, leaving 200 pending with one counter each', async () => {
      await seedPending(OUTBOX_CAP - 1);
      const writers = Array.from({ length: PARALLEL_WRITERS }, (_, index) => `writer-${index}`);
      for (const msgId of writers) await storeMessage(msgId);
      const { enqueueContact } = await outbox();

      const accepted = await Promise.all(
        writers.map((msgId) => enqueueContact(msgId, RECEIVED_AT)),
      );

      const admitted = writers.filter((_, index) => accepted[index]);
      expect(admitted).toHaveLength(1);
      expect(await pendingCount()).toBe(OUTBOX_CAP);
      expect(await counterCount()).toBe(OUTBOX_CAP);
      const pendingIds = (await redisCommand(url, 'ZRANGE', OUTBOX_KEY, '0', '-1')) as string[];
      const counterIds = (await redisCommand(url, 'HKEYS', ATTEMPTS_KEY)) as string[];
      expect([...counterIds].sort()).toEqual([...pendingIds].sort());
      const [winner = ''] = admitted;
      expect(await scoreOf(winner)).toBe(RECEIVED_AT_SCORE);
      expect(await attemptsOf(winner)).toBe(INITIAL_ATTEMPTS);
    });

    it('admits both of two parallel new ids when two slots are left, leaving 200 pending with one counter each', async () => {
      await seedPending(OUTBOX_CAP - SLOTS_LEFT);
      const writers = Array.from({ length: SLOTS_LEFT }, (_, index) => `writer-${index}`);
      for (const msgId of writers) await storeMessage(msgId);
      const { enqueueContact } = await outbox();

      const accepted = await Promise.all(
        writers.map((msgId) => enqueueContact(msgId, RECEIVED_AT)),
      );

      expect(accepted).toEqual([true, true]);
      expect(await pendingCount()).toBe(OUTBOX_CAP);
      expect(await counterCount()).toBe(OUTBOX_CAP);
      for (const msgId of writers) {
        expect(await scoreOf(msgId)).toBe(RECEIVED_AT_SCORE);
        expect(await attemptsOf(msgId)).toBe(INITIAL_ATTEMPTS);
      }
    });

    it.each([
      { outbox: 'holds only that id', others: 0 },
      { outbox: 'is full', others: OUTBOX_CAP - 1 },
    ])(
      'accepts a repeated pending id, moves it to the new time and starts its failure count again when the outbox $outbox',
      async ({ others }) => {
        await seedPending(others);
        await storeMessage(PENDING_ID);
        await redisCommands(url, [
          ['ZADD', OUTBOX_KEY, RECEIVED_AT_SCORE, PENDING_ID],
          ['HSET', ATTEMPTS_KEY, PENDING_ID, SEEDED_FAILURES],
        ]);
        const { enqueueContact } = await outbox();

        expect(await enqueueContact(PENDING_ID, LATER_RECEIVED_AT)).toBe(true);
        expect(await scoreOf(PENDING_ID)).toBe(String(Date.parse(LATER_RECEIVED_AT)));
        expect(await attemptsOf(PENDING_ID)).toBe(INITIAL_ATTEMPTS);
        expect(await pendingCount()).toBe(others + 1);
      },
    );

    it('moves the score of a repeat forward even when its time is not later', async () => {
      await storeMessage(PENDING_ID);
      const { enqueueContact } = await outbox();
      await enqueueContact(PENDING_ID, LATER_RECEIVED_AT);

      await enqueueContact(PENDING_ID, RECEIVED_AT);

      expect(await scoreOf(PENDING_ID)).toBe(String(Date.parse(LATER_RECEIVED_AT) + 1));
    });

    it('requeues only an id that is already pending', async () => {
      await storeMessage(PENDING_ID);
      await storeMessage(LOST_ID);
      const { enqueueContact, requeuePendingContact } = await outbox();
      await enqueueContact(PENDING_ID, RECEIVED_AT);

      expect(await requeuePendingContact(PENDING_ID, LATER_RECEIVED_AT)).toBe(true);
      expect(await requeuePendingContact(LOST_ID, LATER_RECEIVED_AT)).toBe(false);
      expect(await scoreOf(PENDING_ID)).toBe(String(Date.parse(LATER_RECEIVED_AT)));
      expect(await scoreOf(LOST_ID)).toBeNull();
    });

    it.each([
      { arg: 'score', index: SCORE_ARG },
      { arg: 'cap', index: CAP_ARG },
    ])(
      'answers the admission script with an error and writes nothing when the $arg is not a number',
      async ({ index }) => {
        await storeMessage(PENDING_ID);
        const { enqueueContact } = await outbox();
        await enqueueContact(PENDING_ID, RECEIVED_AT);
        const command = withArg(admissionCommand(), index, NOT_A_NUMBER);
        await redisCommands(url, [
          ['DEL', OUTBOX_KEY, ATTEMPTS_KEY],
          ['SET', messageKey(PENDING_ID), stored(RECEIVED_AT)],
        ]);

        const [reply] = await redisCommands(url, [command]);

        expect(reply).toBeInstanceOf(RespError);
        expect((reply as RespError).message).toContain('score and cap must be numbers');
        expect(await pendingCount()).toBe(0);
        expect(await counterCount()).toBe(0);
      },
    );

    it('refuses an id whose message is not stored and leaves nothing pending', async () => {
      const { enqueueContact } = await outbox();

      await expect(enqueueContact(LOST_ID, RECEIVED_AT)).rejects.toThrow('message is not stored');
      expect(await scoreOf(LOST_ID)).toBeNull();
      expect(await attemptsOf(LOST_ID)).toBeNull();
    });

    it('refuses an id that is already pending when its message is gone and leaves its entry as it was', async () => {
      await redisCommands(url, [
        ['ZADD', OUTBOX_KEY, RECEIVED_AT_SCORE, PENDING_ID],
        ['HSET', ATTEMPTS_KEY, PENDING_ID, SEEDED_FAILURES],
      ]);
      const { enqueueContact } = await outbox();

      await expect(enqueueContact(PENDING_ID, LATER_RECEIVED_AT)).rejects.toThrow(
        'message is not stored',
      );
      expect(await scoreOf(PENDING_ID)).toBe(RECEIVED_AT_SCORE);
      expect(await attemptsOf(PENDING_ID)).toBe(SEEDED_FAILURES);
      expect(await pendingCount()).toBe(1);
    });

    it('leaves nothing pending when the attempts counter cannot be written', async () => {
      await storeMessage(PENDING_ID);
      await redisCommand(url, 'SET', ATTEMPTS_KEY, 'not a hash');
      const { enqueueContact } = await outbox();

      await expect(enqueueContact(PENDING_ID, RECEIVED_AT)).rejects.toThrow('WRONGTYPE');
      expect(await scoreOf(PENDING_ID)).toBeNull();
      expect(await pendingCount()).toBe(0);
    });
  });

  describe('changes to an entry that the job has read', () => {
    const readScore = Number(RECEIVED_AT_SCORE);

    async function seedEntry(withMessage = true) {
      if (withMessage) await storeMessage(PENDING_ID);
      await redisCommands(url, [
        ['ZADD', OUTBOX_KEY, RECEIVED_AT_SCORE, PENDING_ID],
        ['HSET', ATTEMPTS_KEY, PENDING_ID, SEEDED_FAILURES],
      ]);
    }

    const gaveUpScore = () => redisCommand(url, 'ZSCORE', GAVE_UP_KEY, PENDING_ID);

    it('counts a failure only while the entry still has the score that was read', async () => {
      await seedEntry();
      const { recordContactFailure } = await outbox();

      expect(await recordContactFailure(PENDING_ID, readScore + 1)).toBe(false);
      expect(await attemptsOf(PENDING_ID)).toBe(SEEDED_FAILURES);
      expect(await recordContactFailure(PENDING_ID, readScore)).toBe(true);
      expect(await attemptsOf(PENDING_ID)).toBe(String(Number(SEEDED_FAILURES) + 1));
      expect(await recordContactFailure(LOST_ID, readScore)).toBe(false);
      expect(await attemptsOf(LOST_ID)).toBeNull();
    });

    it('gives up only on an unchanged entry and keeps the record of the give up', async () => {
      await seedEntry();
      const { giveUpContact } = await outbox();

      expect(await giveUpContact(PENDING_ID, readScore + 1)).toBe(false);
      expect(await scoreOf(PENDING_ID)).toBe(RECEIVED_AT_SCORE);
      expect(await gaveUpScore()).toBeNull();
      expect(await giveUpContact(PENDING_ID, readScore)).toBe(true);
      expect(await scoreOf(PENDING_ID)).toBeNull();
      expect(await attemptsOf(PENDING_ID)).toBeNull();
      expect(await gaveUpScore()).not.toBeNull();
      expect(await messageExists(PENDING_ID)).toBe(true);
    });

    it('drops an orphan only while its message is still missing and the entry unchanged', async () => {
      await seedEntry();
      const { dropOrphanContact } = await outbox();

      expect(await dropOrphanContact(PENDING_ID, readScore)).toBe(false);
      await redisCommand(url, 'DEL', messageKey(PENDING_ID));
      expect(await dropOrphanContact(PENDING_ID, readScore + 1)).toBe(false);
      expect(await scoreOf(PENDING_ID)).toBe(RECEIVED_AT_SCORE);
      expect(await dropOrphanContact(PENDING_ID, readScore)).toBe(true);
      expect(await scoreOf(PENDING_ID)).toBeNull();
      expect(await attemptsOf(PENDING_ID)).toBeNull();
    });
  });

  describe('retention of a repeated message', () => {
    it('gives the record its full 90 days again, so the first deadline cannot take a queued repeat', async () => {
      const { CONTACT_MESSAGE_TTL_SECONDS, saveContactMessage } = await outbox();
      const retentionMs = CONTACT_MESSAGE_TTL_SECONDS * 1_000;
      await storeMessage(PENDING_ID);
      await redisCommand(url, 'PEXPIRE', messageKey(PENDING_ID), String(LIFE_LEFT_MS));

      await saveContactMessage(PENDING_ID, JSON.parse(stored(LATER_RECEIVED_AT)));

      const lifeMs = Number(await redisCommand(url, 'PTTL', messageKey(PENDING_ID)));
      expect(lifeMs).toBeGreaterThan(retentionMs - SLACK_MS);
      expect(lifeMs).toBeLessThanOrEqual(retentionMs);
    });
  });

  describe('cleanup after a submit whose outbox write had an unknown outcome', () => {
    it('keeps the message of an id that is pending and reports it pending', async () => {
      await storeMessage(PENDING_ID);
      const { discardContactMessageUnlessPending, enqueueContact } = await outbox();
      await enqueueContact(PENDING_ID, RECEIVED_AT);

      expect(await discardContactMessageUnlessPending(PENDING_ID)).toBe('pending');
      expect(await messageExists(PENDING_ID)).toBe(true);
    });

    it('discards the message of an id that is not pending in one server command', async () => {
      await storeMessage(LOST_ID);
      const { discardContactMessageUnlessPending } = await outbox();

      expect(await discardContactMessageUnlessPending(LOST_ID)).toBe('discarded');
      expect(await messageExists(LOST_ID)).toBe(false);
      expect(bridge.sent()).toEqual([
        [
          'eval',
          expect.any(String),
          '3',
          OUTBOX_KEY,
          messageKey(LOST_ID),
          'contact:outbox:gave-up',
          LOST_ID,
        ],
      ]);
    });

    it('refuses an admission that lands after the cleanup discarded the message', async () => {
      await storeMessage(LOST_ID);
      const { discardContactMessageUnlessPending, enqueueContact } = await outbox();
      await discardContactMessageUnlessPending(LOST_ID);

      await expect(enqueueContact(LOST_ID, RECEIVED_AT)).rejects.toThrow('message is not stored');
      expect(await pendingCount()).toBe(0);
      expect(await counterCount()).toBe(0);
    });
  });
});
