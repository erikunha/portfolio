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
const STARTING_ATTEMPTS = 1;

type Phase = 'getMessage' | 'getAttempts' | 'incrementAttempts';
const PHASES: Phase[] = ['getMessage', 'getAttempts', 'incrementAttempts'];

const stored = (receivedAt: string): ContactMessage => ({
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  receivedAt,
});

function contactStore(receivedAt: string, attempts = STARTING_ATTEMPTS) {
  const pending = new Set([MSG_ID]);
  const counters = new Map([[MSG_ID, attempts]]);
  const messages = new Map([[MSG_ID, stored(receivedAt)]]);
  const clock = { now: START_MS };
  const deps = (requestId: string, overrides: Partial<RetryDeps> = {}): RetryDeps => ({
    requestId,
    getPendingIds: async () => [...pending],
    getMessage: async (msgId) => messages.get(msgId) ?? null,
    getAttempts: async (msgId) => counters.get(msgId) ?? 0,
    incrementAttempts: async (msgId) => {
      const next = (counters.get(msgId) ?? 0) + 1;
      counters.set(msgId, next);
      return next;
    },
    releaseAttempt: vi.fn(async (msgId: string, reserved: number) => {
      if (counters.get(msgId) !== reserved) return false;
      counters.set(msgId, reserved - 1);
      return true;
    }),
    removePending: vi.fn(async (msgId: string) => {
      pending.delete(msgId);
      counters.delete(msgId);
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
        expect([...store.pending]).toEqual([]);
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
      'defers the message when the run is %i ms old, leaving it pending with its attempt count unchanged',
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
        expect([...store.pending]).toEqual([MSG_ID]);
        expect(store.counters.get(MSG_ID)).toBe(STARTING_ATTEMPTS);
        expect(deps.log.warn).toHaveBeenCalledWith('contact retry deadline reached', {
          requestId: 'run',
          remaining: 1,
        });
      },
    );
  });

  it('releases only the reservation its own increment returned', async () => {
    const store = contactStore(receivedAgo(FRESH_AGE_MS));
    const deps = advanceDuring(store.deps('run'), 'incrementAttempts', () => {
      store.clock.now = START_MS + START_DEADLINE_MS;
    });

    await retryPendingContacts(() => store.clock.now, deps);

    expect(deps.releaseAttempt).toHaveBeenCalledWith(MSG_ID, STARTING_ATTEMPTS + 1);
  });

  it('keeps the reservation of an overlapping worker when a deferred worker releases its own', async () => {
    const store = contactStore(receivedAgo(FRESH_AGE_MS));
    const late = store.deps('late');
    const overlapping = store.deps('overlapping', { deliver: vi.fn(async () => false) });
    const lateDeps: RetryDeps = {
      ...late,
      incrementAttempts: async (msgId) => {
        const reserved = await late.incrementAttempts(msgId);
        await retryPendingContacts(() => START_MS, overlapping);
        store.clock.now = START_MS + START_DEADLINE_MS;
        return reserved;
      },
    };

    await retryPendingContacts(() => store.clock.now, lateDeps);

    expect(overlapping.deliver).toHaveBeenCalledOnce();
    expect(lateDeps.deliver).not.toHaveBeenCalled();
    expect(store.counters.get(MSG_ID)).toBe(STARTING_ATTEMPTS + 2);
    expect([...store.pending]).toEqual([MSG_ID]);
  });

  it('never authorizes a fourth send when two workers race for the third attempt', async () => {
    const store = contactStore(receivedAgo(FRESH_AGE_MS), CONTACT_MAX_RETRY_ATTEMPTS - 1);
    let bothReserved: () => void = () => undefined;
    const barrier = new Promise<void>((resolve) => {
      bothReserved = resolve;
    });
    let reservations = 0;
    const racing = (requestId: string) => {
      const deps = store.deps(requestId);
      return {
        ...deps,
        incrementAttempts: async (msgId: string) => {
          const reserved = await deps.incrementAttempts(msgId);
          reservations++;
          if (reservations === 2) bothReserved();
          await barrier;
          return reserved;
        },
      };
    };
    const first = racing('first');
    const second = racing('second');

    const [a, b] = await Promise.all([
      retryPendingContacts(() => START_MS, first),
      retryPendingContacts(() => START_MS, second),
    ]);

    expect(a.sent + b.sent).toBe(1);
    expect(a.exhausted + b.exhausted).toBe(1);
    expect(
      vi.mocked(first.deliver).mock.calls.length + vi.mocked(second.deliver).mock.calls.length,
    ).toBe(1);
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
