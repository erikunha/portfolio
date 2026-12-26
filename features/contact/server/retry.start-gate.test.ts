import { describe, expect, it, vi } from 'vitest';
import {
  CONTACT_MAX_RETRY_AGE_MS,
  CONTACT_MAX_RETRY_ATTEMPTS,
  type ContactMessage,
} from './outbox';
import { type RetryDeps, retryPendingContacts } from './retry';

const START_MS = Date.parse('2026-10-24T04:00:00.000Z');
const MSG_ID = 'message-id';
const START_DEADLINE_MS = 40_000;
const FRESH_AGE_MS = 1_000;
const AGE_SHIFT_MS = 10;
const STARTING_FAILURES = 1;

type Phase = 'getQueuedAt' | 'getMessage' | 'getFailures';
const PHASES: Phase[] = ['getQueuedAt', 'getMessage', 'getFailures'];

const stored = (receivedAt: string): ContactMessage => ({
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  receivedAt,
});

function contactStore(receivedAt: string, failures = STARTING_FAILURES) {
  const pending = new Map([[MSG_ID, Date.parse(receivedAt)]]);
  const counters = new Map([[MSG_ID, failures]]);
  const messages = new Map([[MSG_ID, stored(receivedAt)]]);
  const clock = { now: START_MS };
  const drop = (msgId: string) => {
    counters.delete(msgId);
    return pending.delete(msgId);
  };
  const deps = (requestId: string, overrides: Partial<RetryDeps> = {}): RetryDeps => ({
    requestId,
    getPendingIds: async () => [...pending.keys()],
    getQueuedAt: async (msgId) => pending.get(msgId) ?? null,
    getMessage: async (msgId) => messages.get(msgId) ?? null,
    getFailures: async (msgId) => counters.get(msgId) ?? 0,
    recordFailure: async (msgId, queuedAt) => {
      if (pending.get(msgId) !== queuedAt) return false;
      counters.set(msgId, (counters.get(msgId) ?? 0) + 1);
      return true;
    },
    giveUp: async (msgId, queuedAt) => pending.get(msgId) === queuedAt && drop(msgId),
    dropOrphan: async (msgId, queuedAt) => pending.get(msgId) === queuedAt && drop(msgId),
    removePending: vi.fn(async (msgId: string) => {
      drop(msgId);
    }),
    deliver: vi.fn(async () => true),
    log: { warn: vi.fn(), error: vi.fn() },
    ...overrides,
  });
  return { pending, counters, messages, clock, deps };
}

function advanceDuring<K extends Phase>(deps: RetryDeps, phase: K, advance: () => void): RetryDeps {
  const base = deps[phase] as (msgId: string) => Promise<unknown>;
  return {
    ...deps,
    [phase]: async (msgId: string) => {
      const value = await base(msgId);
      advance();
      return value;
    },
  };
}

const receivedAgo = (ms: number) => new Date(START_MS - ms).toISOString();

describe('retry decides expiry and the start deadline right before each send', () => {
  describe.each(PHASES)('when the clock moves during %s', (phase) => {
    it('still sends a message that stays one millisecond inside the idempotency window', async () => {
      const store = contactStore(receivedAgo(CONTACT_MAX_RETRY_AGE_MS - AGE_SHIFT_MS));
      const deps = advanceDuring(store.deps('run'), phase, () => {
        store.clock.now = START_MS + AGE_SHIFT_MS - 1;
      });

      expect(await retryPendingContacts(() => store.clock.now, deps)).toEqual({
        sent: 1,
        failed: 0,
        expired: 0,
        exhausted: 0,
      });
      expect(deps.deliver).toHaveBeenCalledWith(MSG_ID, store.messages.get(MSG_ID), 'run');
    });

    it.each([0, 1])(
      'drops instead of sending once the age reaches the window plus %i ms, keeping the audit message',
      async (beyond) => {
        const store = contactStore(receivedAgo(CONTACT_MAX_RETRY_AGE_MS - AGE_SHIFT_MS));
        const deps = advanceDuring(store.deps('run'), phase, () => {
          store.clock.now = START_MS + AGE_SHIFT_MS + beyond;
        });

        expect(await retryPendingContacts(() => store.clock.now, deps)).toEqual({
          sent: 0,
          failed: 0,
          expired: 1,
          exhausted: 0,
        });
        expect(deps.deliver).not.toHaveBeenCalled();
        expect([...store.pending.keys()]).toEqual([]);
        expect(store.messages.get(MSG_ID)).toEqual(
          stored(receivedAgo(CONTACT_MAX_RETRY_AGE_MS - AGE_SHIFT_MS)),
        );
      },
    );

    it('drops instead of sending when the clock becomes unreadable', async () => {
      const store = contactStore(receivedAgo(FRESH_AGE_MS));
      const deps = advanceDuring(store.deps('run'), phase, () => {
        store.clock.now = Number.NaN;
      });

      expect(await retryPendingContacts(() => store.clock.now, deps)).toMatchObject({
        sent: 0,
        expired: 1,
      });
      expect(deps.deliver).not.toHaveBeenCalled();
    });

    it('starts the send when the run is 39,999 ms old', async () => {
      const store = contactStore(receivedAgo(FRESH_AGE_MS));
      const deps = advanceDuring(store.deps('run'), phase, () => {
        store.clock.now = START_MS + START_DEADLINE_MS - 1;
      });

      expect(await retryPendingContacts(() => store.clock.now, deps)).toMatchObject({ sent: 1 });
      expect(deps.deliver).toHaveBeenCalledOnce();
    });

    it.each([START_DEADLINE_MS, 51_000])(
      'defers the message when the run is %i ms old, leaving it pending with its failure count unchanged',
      async (elapsed) => {
        const store = contactStore(receivedAgo(FRESH_AGE_MS));
        const deps = advanceDuring(store.deps('run'), phase, () => {
          store.clock.now = START_MS + elapsed;
        });

        expect(await retryPendingContacts(() => store.clock.now, deps)).toEqual({
          sent: 0,
          failed: 0,
          expired: 0,
          exhausted: 0,
        });
        expect(deps.deliver).not.toHaveBeenCalled();
        expect([...store.pending.keys()]).toEqual([MSG_ID]);
        expect(store.counters.get(MSG_ID)).toBe(STARTING_FAILURES);
        expect(deps.log.warn).toHaveBeenCalledWith('contact retry deadline reached', {
          requestId: 'run',
          remaining: 1,
        });
      },
    );
  });

  it('counts no failure against a repeat queued while the send was failing', async () => {
    const store = contactStore(receivedAgo(FRESH_AGE_MS), 0);
    const deps = store.deps('run', {
      deliver: vi.fn(async () => {
        store.pending.set(MSG_ID, START_MS);
        return false;
      }),
    });

    await retryPendingContacts(() => START_MS, deps);

    expect(store.counters.get(MSG_ID)).toBe(0);
    expect([...store.pending.keys()]).toEqual([MSG_ID]);
  });

  it('lets two workers that race for the last attempt send under one id, then gives up once', async () => {
    const store = contactStore(receivedAgo(FRESH_AGE_MS), CONTACT_MAX_RETRY_ATTEMPTS - 1);
    const refusing = () => store.deps('racing', { deliver: vi.fn(async () => false) });

    await Promise.all([
      retryPendingContacts(() => START_MS, refusing()),
      retryPendingContacts(() => START_MS, refusing()),
    ]);
    const [a, b] = await Promise.all([
      retryPendingContacts(() => START_MS, refusing()),
      retryPendingContacts(() => START_MS, refusing()),
    ]);

    expect(a.exhausted + b.exhausted).toBe(1);
    expect([...store.pending.keys()]).toEqual([]);
  });

  it('sends overlapping retries of one message under the same message id', async () => {
    const store = contactStore(receivedAgo(FRESH_AGE_MS));
    const first = store.deps('first');
    const second = store.deps('second');

    await Promise.all([
      retryPendingContacts(() => START_MS, first),
      retryPendingContacts(() => START_MS, second),
    ]);

    const sentIds = [
      ...vi.mocked(first.deliver).mock.calls,
      ...vi.mocked(second.deliver).mock.calls,
    ].map(([msgId]) => msgId);
    expect(sentIds.length).toBeGreaterThan(0);
    expect(new Set(sentIds)).toEqual(new Set([MSG_ID]));
    expect(store.counters.has(MSG_ID)).toBe(false);
  });
});
