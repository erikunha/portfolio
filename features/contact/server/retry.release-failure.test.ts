import { describe, expect, it, vi } from 'vitest';
import type { ContactMessage } from './outbox';
import { type RetryDeps, retryPendingContacts } from './retry';

const START_MS = Date.parse('2026-10-24T04:00:00.000Z');
const START_DEADLINE_MS = 40_000;
const FRESH_AGE_MS = 1_000;
const FIRST_ID = 'first-id';
const SECOND_ID = 'second-id';
const STARTING_ATTEMPTS = 1;

const stored: ContactMessage = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  receivedAt: new Date(START_MS - FRESH_AGE_MS).toISOString(),
};

function deadlineDuringReservation(releaseAttempt: RetryDeps['releaseAttempt']) {
  const clock = { now: START_MS };
  const deps: RetryDeps = {
    requestId: 'run',
    getPendingIds: async () => [FIRST_ID, SECOND_ID],
    getMessage: vi.fn(async () => stored),
    getAttempts: async () => STARTING_ATTEMPTS,
    incrementAttempts: async () => {
      clock.now = START_MS + START_DEADLINE_MS;
      return STARTING_ATTEMPTS + 1;
    },
    releaseAttempt: vi.fn(releaseAttempt),
    removePending: vi.fn(async () => undefined),
    deliver: vi.fn(async () => true),
    log: { warn: vi.fn(), error: vi.fn() },
  };
  return { clock, deps };
}

describe('retry when releasing a reservation fails at the start deadline', () => {
  it('counts and logs the failed release apart from a failed send and stops the run', async () => {
    const { clock, deps } = deadlineDuringReservation(async () => {
      throw new Error('redis down');
    });

    const counts = await retryPendingContacts(() => clock.now, deps);

    expect(counts).toEqual({ sent: 0, failed: 0, expired: 0, exhausted: 0, releaseFailed: 1 });
    expect(deps.log.error).toHaveBeenCalledWith('contact retry release failed', {
      requestId: 'run',
      msgId: FIRST_ID,
    });
    expect(deps.log.error).toHaveBeenCalledOnce();
    expect(deps.log.warn).toHaveBeenCalledWith('contact retry deadline reached', {
      requestId: 'run',
      remaining: 2,
    });
    expect(deps.releaseAttempt).toHaveBeenCalledWith(FIRST_ID, STARTING_ATTEMPTS + 1);
    expect(deps.getMessage).toHaveBeenCalledOnce();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('reports no release failure when the release succeeds', async () => {
    const { clock, deps } = deadlineDuringReservation(async () => true);

    const counts = await retryPendingContacts(() => clock.now, deps);

    expect(counts).toEqual({ sent: 0, failed: 0, expired: 0, exhausted: 0 });
    expect(deps.releaseAttempt).toHaveBeenCalledWith(FIRST_ID, STARTING_ATTEMPTS + 1);
    expect(deps.log.error).not.toHaveBeenCalled();
  });
});
