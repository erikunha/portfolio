import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MS_PER_MINUTE, MS_PER_SECOND } from '@/lib/time/time';
import {
  CONTACT_MAX_RETRY_AGE_MS,
  CONTACT_MAX_RETRY_ATTEMPTS,
  CONTACT_OUTBOX_MAX,
  type ContactMessage,
} from './outbox';
import { type RetryDeps, retryPendingContacts } from './retry';
import { type SubmitDeps, type SubmitInput, submitContact } from './submit';

export type ContactStore = Pick<
  SubmitDeps,
  'saveMessage' | 'discardUnlessPending' | 'enqueue' | 'isQueued'
> &
  Pick<
    RetryDeps,
    | 'getPendingIds'
    | 'getMessage'
    | 'getAttempts'
    | 'incrementAttempts'
    | 'releaseAttempt'
    | 'removePending'
  >;

export interface ContactStorageHarness {
  store: ContactStore;
  forgetMessage: (msgId: string) => Promise<void>;
  seedOutbox: (count: number) => Promise<void>;
  close: () => Promise<void>;
}

type OpenHarness = () => Promise<ContactStorageHarness>;

const T0 = Date.parse('2026-10-24T02:00:00.000Z');
const RECEIVED_AT = new Date(T0).toISOString();
const START_DEADLINE_MS = 40_000;
const MSG_ID = 'message-id';
const OTHER_ID = 'other-id';
const REQUEST_ID = 'contract-run';

const payload = (receivedAt = RECEIVED_AT): ContactMessage => ({
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  receivedAt,
});

const input = (msgId: string): SubmitInput => ({
  msgId,
  requestId: REQUEST_ID,
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
});

const noLog = () => ({ warn: vi.fn(), error: vi.fn() });

export function describeContactStorageContract(label: string, open: OpenHarness): void {
  describe(`contact submit and retry on ${label}`, () => {
    let harness: ContactStorageHarness;
    let store: ContactStore;
    let clock: number;

    beforeEach(async () => {
      harness = await open();
      store = harness.store;
      clock = T0;
    });
    afterEach(async () => {
      await harness.close();
    });

    const submit = (msgId: string, deliver: boolean, at = clock) =>
      submitContact(input(msgId), {
        saveMessage: store.saveMessage,
        discardUnlessPending: store.discardUnlessPending,
        enqueue: store.enqueue,
        isQueued: store.isQueued,
        deliver: vi.fn(async () => deliver),
        now: () => at,
        log: noLog(),
      });

    const retry = (deliver: RetryDeps['deliver'], overrides: Partial<RetryDeps> = {}) =>
      retryPendingContacts(() => clock, {
        requestId: REQUEST_ID,
        getPendingIds: store.getPendingIds,
        getMessage: store.getMessage,
        getAttempts: store.getAttempts,
        incrementAttempts: store.incrementAttempts,
        releaseAttempt: store.releaseAttempt,
        removePending: store.removePending,
        deliver,
        log: noLog(),
        ...overrides,
      });

    const delivering = (result: boolean) => vi.fn(async () => result);

    async function queue(msgId: string, receivedAt = RECEIVED_AT) {
      await store.saveMessage(msgId, payload(receivedAt));
      return store.enqueue(msgId, receivedAt);
    }

    describe('storage', () => {
      it('reads a saved message back unchanged and answers null for an unknown id', async () => {
        await store.saveMessage(MSG_ID, payload());

        expect(await store.getMessage(MSG_ID)).toEqual(payload());
        expect(await store.getMessage(OTHER_ID)).toBeNull();
      });

      it('keeps a saved message out of the outbox until it is enqueued', async () => {
        await store.saveMessage(MSG_ID, payload());

        expect(await store.isQueued(MSG_ID)).toBe(false);
        expect(await store.getPendingIds()).toEqual([]);
      });
    });

    describe('admission', () => {
      it('admits a stored message with a zero attempt counter', async () => {
        expect(await queue(MSG_ID)).toBe(true);

        expect(await store.isQueued(MSG_ID)).toBe(true);
        expect(await store.getPendingIds()).toEqual([MSG_ID]);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
      });

      it('accepts an id that is already pending and keeps its attempts', async () => {
        await queue(MSG_ID);
        await store.incrementAttempts(MSG_ID);

        expect(await store.enqueue(MSG_ID, new Date(T0 + MS_PER_MINUTE).toISOString())).toBe(true);
        expect(await store.getPendingIds()).toEqual([MSG_ID]);
        expect(await store.getAttempts(MSG_ID)).toBe(1);
      });

      it('refuses an id whose message is not stored and leaves nothing pending', async () => {
        await expect(store.enqueue(MSG_ID, RECEIVED_AT)).rejects.toThrow('message is not stored');

        expect(await store.isQueued(MSG_ID)).toBe(false);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
      });

      it('refuses a receivedAt that is not a date and leaves nothing pending', async () => {
        await store.saveMessage(MSG_ID, payload());

        await expect(store.enqueue(MSG_ID, 'not a date')).rejects.toThrow(RangeError);
        expect(await store.isQueued(MSG_ID)).toBe(false);
      });

      it('answers false for a new id once the outbox holds its cap, and still accepts a pending id', async () => {
        await harness.seedOutbox(CONTACT_OUTBOX_MAX);

        expect(await queue(OTHER_ID)).toBe(false);
        expect(await store.isQueued(OTHER_ID)).toBe(false);
        expect(await store.getPendingIds()).toHaveLength(CONTACT_OUTBOX_MAX);
        expect(await store.enqueue('seeded-0', RECEIVED_AT)).toBe(true);
        expect(await store.getPendingIds()).toHaveLength(CONTACT_OUTBOX_MAX);
      });

      it('lists pending ids oldest receivedAt first', async () => {
        await queue('newest', new Date(T0 + 2 * MS_PER_MINUTE).toISOString());
        await queue('oldest', new Date(T0).toISOString());
        await queue('middle', new Date(T0 + MS_PER_MINUTE).toISOString());

        expect(await store.getPendingIds()).toEqual(['oldest', 'middle', 'newest']);
      });
    });

    describe('attempt counter', () => {
      it('counts up from zero for an id with no counter', async () => {
        expect(await store.getAttempts(MSG_ID)).toBe(0);
        expect(await store.incrementAttempts(MSG_ID)).toBe(1);
        expect(await store.incrementAttempts(MSG_ID)).toBe(2);
        expect(await store.getAttempts(MSG_ID)).toBe(2);
      });

      it('releases a reservation only while the counter still equals the reserved value', async () => {
        await store.incrementAttempts(MSG_ID);
        const reserved = await store.incrementAttempts(MSG_ID);

        expect(await store.releaseAttempt(MSG_ID, reserved + 1)).toBe(false);
        expect(await store.getAttempts(MSG_ID)).toBe(reserved);
        expect(await store.releaseAttempt(MSG_ID, reserved)).toBe(true);
        expect(await store.getAttempts(MSG_ID)).toBe(reserved - 1);
        expect(await store.releaseAttempt(MSG_ID, reserved)).toBe(false);
        expect(await store.getAttempts(MSG_ID)).toBe(reserved - 1);
      });

      it('answers false and creates no counter when it releases an id that has none', async () => {
        expect(await store.releaseAttempt(OTHER_ID, 1)).toBe(false);
        expect(await store.getAttempts(OTHER_ID)).toBe(0);
      });

      it('removes pending membership and the counter but keeps the message', async () => {
        await queue(MSG_ID);
        await store.incrementAttempts(MSG_ID);

        await store.removePending(MSG_ID);

        expect(await store.isQueued(MSG_ID)).toBe(false);
        expect(await store.getPendingIds()).toEqual([]);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
        expect(await store.getMessage(MSG_ID)).toEqual(payload());
      });
    });

    describe('cleanup after an ambiguous submit', () => {
      it('keeps the message of a pending id and reports it pending', async () => {
        await queue(MSG_ID);

        expect(await store.discardUnlessPending(MSG_ID)).toBe('pending');
        expect(await store.getMessage(MSG_ID)).toEqual(payload());
      });

      it('discards the message of an id that is not pending', async () => {
        await store.saveMessage(MSG_ID, payload());

        expect(await store.discardUnlessPending(MSG_ID)).toBe('discarded');
        expect(await store.getMessage(MSG_ID)).toBeNull();
      });

      it('refuses an admission that lands after the cleanup discarded the message', async () => {
        await store.saveMessage(MSG_ID, payload());
        await store.discardUnlessPending(MSG_ID);

        await expect(store.enqueue(MSG_ID, RECEIVED_AT)).rejects.toThrow('message is not stored');
        expect(await store.getPendingIds()).toEqual([]);
      });
    });

    describe('submit', () => {
      it('stores a delivered message and never queues it', async () => {
        expect(await submit(MSG_ID, true)).toBe('sent');

        expect(await store.getMessage(MSG_ID)).toEqual(payload());
        expect(await store.isQueued(MSG_ID)).toBe(false);
      });

      it('queues a message whose delivery failed with a zero attempt counter', async () => {
        expect(await submit(MSG_ID, false)).toBe('queued');

        expect(await store.getMessage(MSG_ID)).toEqual(payload());
        expect(await store.getPendingIds()).toEqual([MSG_ID]);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
      });

      it('discards the message and reports outbox_failed when delivery failed and the outbox is full', async () => {
        await harness.seedOutbox(CONTACT_OUTBOX_MAX);

        expect(await submit(MSG_ID, false)).toBe('outbox_failed');

        expect(await store.getMessage(MSG_ID)).toBeNull();
        expect(await store.isQueued(MSG_ID)).toBe(false);
        expect(await store.getPendingIds()).toHaveLength(CONTACT_OUTBOX_MAX);
      });
    });

    describe('retry', () => {
      it('delivers a queued message, then removes it and its counter and keeps the message', async () => {
        await submit(MSG_ID, false);
        const deliver = delivering(true);

        expect(await retry(deliver)).toEqual({ sent: 1, failed: 0, expired: 0, exhausted: 0 });

        expect(deliver).toHaveBeenCalledExactlyOnceWith(MSG_ID, payload(), REQUEST_ID);
        expect(await store.getPendingIds()).toEqual([]);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
        expect(await store.getMessage(MSG_ID)).toEqual(payload());
      });

      it('keeps a message pending with one attempt counted when delivery fails', async () => {
        await submit(MSG_ID, false);

        expect(await retry(delivering(false))).toEqual({
          sent: 0,
          failed: 1,
          expired: 0,
          exhausted: 0,
        });

        expect(await store.getPendingIds()).toEqual([MSG_ID]);
        expect(await store.getAttempts(MSG_ID)).toBe(1);
      });

      it('delivers on a later run after an earlier run failed', async () => {
        await submit(MSG_ID, false);
        await retry(delivering(false));
        clock += MS_PER_MINUTE;

        expect(await retry(delivering(true))).toEqual({
          sent: 1,
          failed: 0,
          expired: 0,
          exhausted: 0,
        });
        expect(await store.getPendingIds()).toEqual([]);
      });

      it('drops a message as exhausted once it failed the maximum number of attempts', async () => {
        await submit(MSG_ID, false);
        for (let run = 0; run < CONTACT_MAX_RETRY_ATTEMPTS; run++) {
          expect((await retry(delivering(false))).failed).toBe(1);
        }
        const deliver = delivering(true);

        expect(await retry(deliver)).toEqual({ sent: 0, failed: 0, expired: 0, exhausted: 1 });

        expect(deliver).not.toHaveBeenCalled();
        expect(await store.getPendingIds()).toEqual([]);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
      });

      it('drops a message older than the retry window without delivering it', async () => {
        await submit(MSG_ID, false);
        clock += CONTACT_MAX_RETRY_AGE_MS;
        const deliver = delivering(true);

        expect(await retry(deliver)).toEqual({ sent: 0, failed: 0, expired: 1, exhausted: 0 });

        expect(deliver).not.toHaveBeenCalled();
        expect(await store.getPendingIds()).toEqual([]);
      });

      it('drops a pending id whose message is gone as expired', async () => {
        await submit(MSG_ID, false);
        await harness.forgetMessage(MSG_ID);
        const deliver = delivering(true);

        expect(await retry(deliver)).toEqual({ sent: 0, failed: 0, expired: 1, exhausted: 0 });

        expect(deliver).not.toHaveBeenCalled();
        expect(await store.getPendingIds()).toEqual([]);
      });

      it('delivers pending messages oldest first', async () => {
        await submit(OTHER_ID, false, T0 + MS_PER_SECOND);
        await submit(MSG_ID, false, T0);
        const order: string[] = [];

        const counts = await retry(
          vi.fn(async (msgId: string) => {
            order.push(msgId);
            return true;
          }),
        );

        expect(counts.sent).toBe(2);
        expect(order).toEqual([MSG_ID, OTHER_ID]);
      });

      it('releases the reserved attempt and keeps the message pending when the start deadline passes after the reservation', async () => {
        await submit(MSG_ID, false);
        const deliver = delivering(true);

        const counts = await retry(deliver, {
          incrementAttempts: async (msgId) => {
            const reserved = await store.incrementAttempts(msgId);
            clock += START_DEADLINE_MS;
            return reserved;
          },
        });

        expect(counts).toEqual({ sent: 0, failed: 0, expired: 0, exhausted: 0 });
        expect(deliver).not.toHaveBeenCalled();
        expect(await store.getPendingIds()).toEqual([MSG_ID]);
        expect(await store.getAttempts(MSG_ID)).toBe(0);
      });
    });
  });
}
