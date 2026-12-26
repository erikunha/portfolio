import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MS_PER_MINUTE, MS_PER_SECOND } from '@/lib/time/time';
import {
  CONTACT_MAX_RETRY_AGE_MS,
  CONTACT_MAX_RETRY_ATTEMPTS,
  CONTACT_MESSAGE_TTL_SECONDS,
  CONTACT_OUTBOX_MAX,
  type ContactMessage,
} from './outbox';
import { type RetryDeps, retryPendingContacts } from './retry';
import { type SubmitDeps, type SubmitInput, submitContact } from './submit';

export type ContactStore = Pick<
  SubmitDeps,
  'saveMessage' | 'discardUnlessPending' | 'enqueue' | 'requeueIfPending'
> &
  Pick<
    RetryDeps,
    | 'getPendingIds'
    | 'getQueuedAt'
    | 'getMessage'
    | 'getFailures'
    | 'recordFailure'
    | 'giveUp'
    | 'dropOrphan'
    | 'removePending'
  > & { countGiveUps: () => Promise<number> };

interface ContactStorageHarness {
  store: ContactStore;
  forgetMessage: (msgId: string) => Promise<void>;
  seedOutbox: (count: number) => Promise<void>;
  close: () => Promise<void>;
}

type OpenHarness = () => Promise<ContactStorageHarness>;

const T0 = Date.parse('2026-10-24T02:00:00.000Z');
const RECEIVED_AT = new Date(T0).toISOString();
const START_DEADLINE_MS = 40_000;
const MISSED_RUNS_WINDOWS = 3;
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
  deadlineMs: Number.MAX_SAFE_INTEGER,
});

const noLog = () => ({ warn: vi.fn(), error: vi.fn() });

interface Scenario {
  harness: ContactStorageHarness;
  store: ContactStore;
  clock: number;
}

const submitDeps = (scenario: Scenario, deliver: boolean, at: number): SubmitDeps => ({
  saveMessage: scenario.store.saveMessage,
  discardUnlessPending: scenario.store.discardUnlessPending,
  enqueue: scenario.store.enqueue,
  requeueIfPending: scenario.store.requeueIfPending,
  clearPending: scenario.store.removePending,
  deliver: vi.fn(async () => deliver),
  now: () => at,
  allowUnstoredSend: vi.fn(async () => true),
  log: noLog(),
});

const submit = (scenario: Scenario, msgId: string, deliver: boolean, at = scenario.clock) =>
  submitContact(input(msgId), submitDeps(scenario, deliver, at));

const submitWithNoSaveAndNoSend = (scenario: Scenario, msgId: string) =>
  submitContact(input(msgId), {
    ...submitDeps(scenario, false, scenario.clock),
    saveMessage: async () => {
      throw new Error('store write failed');
    },
  });

const retry = (
  scenario: Scenario,
  deliver: RetryDeps['deliver'],
  overrides: Partial<RetryDeps> = {},
) =>
  retryPendingContacts(() => scenario.clock, {
    requestId: REQUEST_ID,
    getPendingIds: scenario.store.getPendingIds,
    getQueuedAt: scenario.store.getQueuedAt,
    getMessage: scenario.store.getMessage,
    getFailures: scenario.store.getFailures,
    recordFailure: scenario.store.recordFailure,
    giveUp: scenario.store.giveUp,
    dropOrphan: scenario.store.dropOrphan,
    removePending: scenario.store.removePending,
    deliver,
    log: noLog(),
    ...overrides,
  });

const delivering = (result: boolean) => vi.fn(async () => result);

const isQueued = async (scenario: Scenario, msgId: string) =>
  (await scenario.store.getQueuedAt(msgId)) !== null;

async function queue(scenario: Scenario, msgId: string, receivedAt = RECEIVED_AT) {
  await scenario.store.saveMessage(msgId, payload(receivedAt));
  return scenario.store.enqueue(msgId, receivedAt);
}

function describeStorage(scenario: Scenario): void {
  describe('storage', () => {
    it('reads a saved message back unchanged and answers null for an unknown id', async () => {
      await scenario.store.saveMessage(MSG_ID, payload());

      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
      expect(await scenario.store.getMessage(OTHER_ID)).toBeNull();
    });

    it('keeps a saved message out of the outbox until it is enqueued', async () => {
      await scenario.store.saveMessage(MSG_ID, payload());

      expect(await isQueued(scenario, MSG_ID)).toBe(false);
      expect(await scenario.store.getPendingIds()).toEqual([]);
    });
  });
}

function describeAdmission(scenario: Scenario): void {
  describe('admission', () => {
    it('admits a stored message with a zero attempt counter', async () => {
      expect(await queue(scenario, MSG_ID)).toBe(true);

      expect(await isQueued(scenario, MSG_ID)).toBe(true);
      expect(await scenario.store.getPendingIds()).toEqual([MSG_ID]);
      expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
    });

    it('refuses an id whose message is not stored and leaves nothing pending', async () => {
      await expect(scenario.store.enqueue(MSG_ID, RECEIVED_AT)).rejects.toThrow(
        'message is not stored',
      );

      expect(await isQueued(scenario, MSG_ID)).toBe(false);
      expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
    });

    it('refuses a receivedAt that is not a date and leaves nothing pending', async () => {
      await scenario.store.saveMessage(MSG_ID, payload());

      await expect(scenario.store.enqueue(MSG_ID, 'not a date')).rejects.toThrow(RangeError);
      expect(await isQueued(scenario, MSG_ID)).toBe(false);
    });

    it('answers false for a new id once the outbox holds its cap, and still accepts a pending id', async () => {
      await scenario.harness.seedOutbox(CONTACT_OUTBOX_MAX);

      expect(await queue(scenario, OTHER_ID)).toBe(false);
      expect(await isQueued(scenario, OTHER_ID)).toBe(false);
      expect(await scenario.store.getPendingIds()).toHaveLength(CONTACT_OUTBOX_MAX);
      expect(await scenario.store.enqueue('seeded-0', RECEIVED_AT)).toBe(true);
      expect(await scenario.store.getPendingIds()).toHaveLength(CONTACT_OUTBOX_MAX);
    });

    it('lists pending ids oldest receivedAt first', async () => {
      await queue(scenario, 'newest', new Date(T0 + 2 * MS_PER_MINUTE).toISOString());
      await queue(scenario, 'oldest', new Date(T0).toISOString());
      await queue(scenario, 'middle', new Date(T0 + MS_PER_MINUTE).toISOString());

      expect(await scenario.store.getPendingIds()).toEqual(['oldest', 'middle', 'newest']);
    });
  });
}

function describeRenewal(scenario: Scenario): void {
  describe('renewal of a pending id', () => {
    it('accepts an id that is already pending, moves it forward and starts its failures again', async () => {
      await queue(scenario, MSG_ID);
      await scenario.store.recordFailure(MSG_ID, T0);

      expect(await scenario.store.enqueue(MSG_ID, new Date(T0 + MS_PER_MINUTE).toISOString())).toBe(
        true,
      );
      expect(await scenario.store.getPendingIds()).toEqual([MSG_ID]);
      expect(await scenario.store.getQueuedAt(MSG_ID)).toBe(T0 + MS_PER_MINUTE);
      expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
    });

    it('requeues only an id that is already pending', async () => {
      await scenario.store.saveMessage(OTHER_ID, payload());
      await queue(scenario, MSG_ID);

      expect(await scenario.store.requeueIfPending(MSG_ID, RECEIVED_AT)).toBe(true);
      expect(await scenario.store.getQueuedAt(MSG_ID)).toBe(T0 + 1);
      expect(await scenario.store.requeueIfPending(OTHER_ID, RECEIVED_AT)).toBe(false);
      expect(await isQueued(scenario, OTHER_ID)).toBe(false);
    });
  });
}

function describeEntryChanges(scenario: Scenario): void {
  describe('changes to an entry that was read', () => {
    it('counts a failure only against the entry as it was read', async () => {
      await queue(scenario, MSG_ID);

      expect(await scenario.store.recordFailure(MSG_ID, T0 + 1)).toBe(false);
      expect(await scenario.store.recordFailure(MSG_ID, T0)).toBe(true);
      expect(await scenario.store.recordFailure(OTHER_ID, T0)).toBe(false);
      expect(await scenario.store.getFailures(MSG_ID)).toBe(1);
      expect(await scenario.store.getFailures(OTHER_ID)).toBe(0);
    });

    it('gives up only on an unchanged entry and keeps the message', async () => {
      await queue(scenario, MSG_ID);

      expect(await scenario.store.giveUp(MSG_ID, T0 + 1)).toBe(false);
      expect(await scenario.store.giveUp(MSG_ID, T0)).toBe(true);
      expect(await scenario.store.getPendingIds()).toEqual([]);
      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
    });

    it('drops an orphan only while its message is missing', async () => {
      await queue(scenario, MSG_ID);

      expect(await scenario.store.dropOrphan(MSG_ID, T0)).toBe(false);
      await scenario.harness.forgetMessage(MSG_ID);
      expect(await scenario.store.dropOrphan(MSG_ID, T0)).toBe(true);
      expect(await scenario.store.getPendingIds()).toEqual([]);
    });

    it('removes pending membership and the failure count but keeps the message', async () => {
      await queue(scenario, MSG_ID);
      await scenario.store.recordFailure(MSG_ID, T0);

      await scenario.store.removePending(MSG_ID);

      expect(await isQueued(scenario, MSG_ID)).toBe(false);
      expect(await scenario.store.getPendingIds()).toEqual([]);
      expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
    });
  });
}

function describeCleanup(scenario: Scenario): void {
  describe('cleanup after an ambiguous submit', () => {
    it('keeps the message of a pending id and reports it pending', async () => {
      await queue(scenario, MSG_ID);

      expect(await scenario.store.discardUnlessPending(MSG_ID)).toBe('pending');
      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
    });

    it('discards the message of an id that is not pending', async () => {
      await scenario.store.saveMessage(MSG_ID, payload());

      expect(await scenario.store.discardUnlessPending(MSG_ID)).toBe('discarded');
      expect(await scenario.store.getMessage(MSG_ID)).toBeNull();
    });

    it('never discards the only copy of a message the retry gave up on', async () => {
      await queue(scenario, MSG_ID);
      await scenario.store.giveUp(MSG_ID, T0);

      expect(await scenario.store.discardUnlessPending(MSG_ID)).toBe('discarded');
      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
    });

    it('takes the new arrival time when the same id is saved again', async () => {
      await scenario.store.saveMessage(MSG_ID, payload());
      const later = new Date(T0 + MS_PER_MINUTE).toISOString();
      await scenario.store.saveMessage(MSG_ID, payload(later));

      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload(later));
    });

    it('refuses an admission that lands after the cleanup discarded the message', async () => {
      await scenario.store.saveMessage(MSG_ID, payload());
      await scenario.store.discardUnlessPending(MSG_ID);

      await expect(scenario.store.enqueue(MSG_ID, RECEIVED_AT)).rejects.toThrow(
        'message is not stored',
      );
      expect(await scenario.store.getPendingIds()).toEqual([]);
    });
  });
}

function describeSubmit(scenario: Scenario): void {
  describe('submit', () => {
    it('stores a delivered message and never queues it', async () => {
      expect(await submit(scenario, MSG_ID, true)).toBe('sent');

      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
      expect(await isQueued(scenario, MSG_ID)).toBe(false);
    });

    it('queues a message whose delivery failed with a zero attempt counter', async () => {
      expect(await submit(scenario, MSG_ID, false)).toBe('queued');

      expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
      expect(await scenario.store.getPendingIds()).toEqual([MSG_ID]);
      expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
    });

    it('discards the message and reports outbox_failed when delivery failed and the outbox is full', async () => {
      await scenario.harness.seedOutbox(CONTACT_OUTBOX_MAX);

      expect(await submit(scenario, MSG_ID, false)).toBe('outbox_failed');

      expect(await scenario.store.getMessage(MSG_ID)).toBeNull();
      expect(await isQueued(scenario, MSG_ID)).toBe(false);
      expect(await scenario.store.getPendingIds()).toHaveLength(CONTACT_OUTBOX_MAX);
    });
  });
}

function describeLostRecord(scenario: Scenario): void {
  describe('a pending id whose record was deleted and whose entry stayed', () => {
    beforeEach(async () => {
      await queue(scenario, MSG_ID);
      await scenario.harness.forgetMessage(MSG_ID);
    });

    it('is not reported pending by the cleanup', async () => {
      expect(await scenario.store.discardUnlessPending(MSG_ID)).toBe('discarded');
    });

    it('is not answered as queued when the repeat can be neither stored nor sent', async () => {
      expect(await submitWithNoSaveAndNoSend(scenario, MSG_ID)).toBe('storage_failed');
      expect(await scenario.store.getMessage(MSG_ID)).toBeNull();
    });
  });
}

function describeGiveUpMarks(scenario: Scenario): void {
  describe('give-up marks', () => {
    it('counts a mark only while it is younger than 90 days, and removes it after that', async () => {
      const retentionMs = CONTACT_MESSAGE_TTL_SECONDS * MS_PER_SECOND;
      vi.useFakeTimers({ toFake: ['Date'], now: T0 });
      await queue(scenario, MSG_ID);
      await scenario.store.giveUp(MSG_ID, T0);
      vi.setSystemTime(T0 + 1);
      await queue(scenario, OTHER_ID);
      await scenario.store.giveUp(OTHER_ID, T0);

      vi.setSystemTime(T0 + retentionMs - 1);
      expect(await scenario.store.countGiveUps()).toBe(2);
      vi.setSystemTime(T0 + retentionMs);
      expect(await scenario.store.countGiveUps()).toBe(1);
      vi.setSystemTime(T0);
      expect(await scenario.store.countGiveUps()).toBe(1);
    });
  });
}

function itDeliversAndCounts(scenario: Scenario): void {
  it('delivers a queued message, then removes it and its counter and keeps the message', async () => {
    await submit(scenario, MSG_ID, false);
    const deliver = delivering(true);

    expect(await retry(scenario, deliver)).toEqual({
      sent: 1,
      failed: 0,
      expired: 0,
      exhausted: 0,
    });

    expect(deliver).toHaveBeenCalledExactlyOnceWith(MSG_ID, payload(), REQUEST_ID);
    expect(await scenario.store.getPendingIds()).toEqual([]);
    expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
    expect(await scenario.store.getMessage(MSG_ID)).toEqual(payload());
  });

  it('keeps a message pending with one attempt counted when delivery fails', async () => {
    await submit(scenario, MSG_ID, false);

    expect(await retry(scenario, delivering(false))).toEqual({
      sent: 0,
      failed: 1,
      expired: 0,
      exhausted: 0,
    });

    expect(await scenario.store.getPendingIds()).toEqual([MSG_ID]);
    expect(await scenario.store.getFailures(MSG_ID)).toBe(1);
  });

  it('delivers on a later run after an earlier run failed', async () => {
    await submit(scenario, MSG_ID, false);
    await retry(scenario, delivering(false));
    scenario.clock += MS_PER_MINUTE;

    expect(await retry(scenario, delivering(true))).toEqual({
      sent: 1,
      failed: 0,
      expired: 0,
      exhausted: 0,
    });
    expect(await scenario.store.getPendingIds()).toEqual([]);
  });
}

function itDropsFromTheOutbox(scenario: Scenario): void {
  it('drops a message as exhausted once it failed the maximum number of attempts', async () => {
    await submit(scenario, MSG_ID, false);
    for (let run = 0; run < CONTACT_MAX_RETRY_ATTEMPTS; run++) {
      expect((await retry(scenario, delivering(false))).failed).toBe(1);
    }
    const deliver = delivering(true);

    expect(await retry(scenario, deliver)).toEqual({
      sent: 0,
      failed: 0,
      expired: 0,
      exhausted: 1,
    });

    expect(deliver).not.toHaveBeenCalled();
    expect(await scenario.store.getPendingIds()).toEqual([]);
    expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
  });

  it('gives up without sending on a failed message older than the retry window', async () => {
    await submit(scenario, MSG_ID, false);
    await retry(scenario, delivering(false));
    scenario.clock += CONTACT_MAX_RETRY_AGE_MS;
    const deliver = delivering(true);

    expect(await retry(scenario, deliver)).toEqual({
      sent: 0,
      failed: 0,
      expired: 1,
      exhausted: 0,
    });

    expect(deliver).not.toHaveBeenCalled();
    expect(await scenario.store.getPendingIds()).toEqual([]);
  });

  it('sends a message that no job has tried yet, however old', async () => {
    await submit(scenario, MSG_ID, false);
    scenario.clock += MISSED_RUNS_WINDOWS * CONTACT_MAX_RETRY_AGE_MS;

    expect((await retry(scenario, delivering(true))).sent).toBe(1);
  });

  it('drops a pending id whose message is gone as expired', async () => {
    await submit(scenario, MSG_ID, false);
    await scenario.harness.forgetMessage(MSG_ID);
    const deliver = delivering(true);

    expect(await retry(scenario, deliver)).toEqual({
      sent: 0,
      failed: 0,
      expired: 1,
      exhausted: 0,
    });

    expect(deliver).not.toHaveBeenCalled();
    expect(await scenario.store.getPendingIds()).toEqual([]);
  });
}

function itOrdersAndDefers(scenario: Scenario): void {
  it('delivers pending messages oldest first', async () => {
    await submit(scenario, OTHER_ID, false, T0 + MS_PER_SECOND);
    await submit(scenario, MSG_ID, false, T0);
    const order: string[] = [];

    const counts = await retry(
      scenario,
      vi.fn(async (msgId: string) => {
        order.push(msgId);
        return true;
      }),
    );

    expect(counts.sent).toBe(2);
    expect(order).toEqual([MSG_ID, OTHER_ID]);
  });

  it('leaves a message pending and uncounted when the start deadline passes before its send', async () => {
    await submit(scenario, MSG_ID, false);
    const deliver = delivering(true);

    const counts = await retry(scenario, deliver, {
      getFailures: async (msgId) => {
        const failures = await scenario.store.getFailures(msgId);
        scenario.clock += START_DEADLINE_MS;
        return failures;
      },
    });

    expect(counts).toEqual({ sent: 0, failed: 0, expired: 0, exhausted: 0 });
    expect(deliver).not.toHaveBeenCalled();
    expect(await scenario.store.getPendingIds()).toEqual([MSG_ID]);
    expect(await scenario.store.getFailures(MSG_ID)).toBe(0);
  });
}

export function describeContactStorageContract(label: string, open: OpenHarness): void {
  describe(`contact submit and retry on ${label}`, () => {
    const scenario = { clock: T0 } as Scenario;

    beforeEach(async () => {
      scenario.harness = await open();
      scenario.store = scenario.harness.store;
      scenario.clock = T0;
    });
    afterEach(async () => {
      vi.useRealTimers();
      await scenario.harness.close();
    });

    describeStorage(scenario);
    describeAdmission(scenario);
    describeRenewal(scenario);
    describeEntryChanges(scenario);
    describeCleanup(scenario);
    describeSubmit(scenario);
    describeLostRecord(scenario);
    describeGiveUpMarks(scenario);
    describe('retry', () => {
      itDeliversAndCounts(scenario);
      itDropsFromTheOutbox(scenario);
      itOrdersAndDefers(scenario);
    });
  });
}
