import { describe, expect, it, vi } from 'vitest';
import { CONTACT_MAX_RETRY_ATTEMPTS, type ContactMessage } from './outbox';
import { type RetryDeps, retryPendingContacts } from './retry';

const NOW_MS = Date.parse('2026-10-24T04:00:00.000Z');
const RECEIVED_AT = '2026-10-24T00:00:00.000Z';
const FRESH_QUEUED_AT = Date.parse(RECEIVED_AT);
const EXPIRED_QUEUED_AT = Date.parse('2026-10-22T00:00:00.000Z');
const REQUEST_ID = 'retry-run';
const DEADLINE_MS = 40_000;

const stored: ContactMessage = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  receivedAt: RECEIVED_AT,
};

function makeDeps(overrides: Partial<RetryDeps> = {}): RetryDeps {
  return {
    requestId: REQUEST_ID,
    getPendingIds: vi.fn().mockResolvedValue(['a']),
    getQueuedAt: vi.fn().mockResolvedValue(FRESH_QUEUED_AT),
    getMessage: vi.fn().mockResolvedValue(stored),
    getFailures: vi.fn().mockResolvedValue(0),
    recordFailure: vi.fn().mockResolvedValue(true),
    giveUp: vi.fn().mockResolvedValue(true),
    dropOrphan: vi.fn().mockResolvedValue(true),
    removePending: vi.fn().mockResolvedValue(undefined),
    deliver: vi.fn().mockResolvedValue(true),
    log: { warn: vi.fn(), error: vi.fn() },
    ...overrides,
  };
}

const counts = (sent = 0, failed = 0, expired = 0, exhausted = 0) => ({
  sent,
  failed,
  expired,
  exhausted,
});

describe('retryPendingContacts', () => {
  it('delivers a pending message and removes it from the outbox', async () => {
    const deps = makeDeps();
    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts(1));
    expect(deps.deliver).toHaveBeenCalledWith('a', stored, REQUEST_ID);
    expect(deps.removePending).toHaveBeenCalledWith('a');
  });

  it('keeps the message pending and counts a failure when delivery fails', async () => {
    const deps = makeDeps({ deliver: vi.fn().mockResolvedValue(false) });
    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts(0, 1));
    expect(deps.removePending).not.toHaveBeenCalled();
    expect(deps.recordFailure).toHaveBeenCalledWith('a', FRESH_QUEUED_AT);
  });

  it('drops a message that is missing from storage as expired', async () => {
    const deps = makeDeps({ getMessage: vi.fn().mockResolvedValue(null) });
    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts(0, 0, 1));
    expect(deps.dropOrphan).toHaveBeenCalledWith('a', FRESH_QUEUED_AT);
    expect(deps.log.warn).toHaveBeenCalledWith('contact retry dropped', {
      requestId: REQUEST_ID,
      msgId: 'a',
      reason: 'expired',
    });
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it.each([
    ['is older than the retry window', 1, EXPIRED_QUEUED_AT, counts(0, 0, 1)],
    ['reached the failure cap', CONTACT_MAX_RETRY_ATTEMPTS, FRESH_QUEUED_AT, counts(0, 0, 0, 1)],
  ])(
    'gives up without sending on a message that failed and %s',
    async (_label, failures, queuedAt, expected) => {
      const deps = makeDeps({
        getFailures: vi.fn().mockResolvedValue(failures),
        getQueuedAt: vi.fn().mockResolvedValue(queuedAt),
      });

      expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(expected);
      expect(deps.giveUp).toHaveBeenCalledWith('a', queuedAt);
      expect(deps.deliver).not.toHaveBeenCalled();
    },
  );

  it('sends a message with no failed send since it was queued, however old', async () => {
    const deps = makeDeps({ getQueuedAt: vi.fn().mockResolvedValue(EXPIRED_QUEUED_AT) });

    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts(1));
    expect(deps.giveUp).not.toHaveBeenCalled();
  });

  it.each([
    ['gave up', { getFailures: vi.fn().mockResolvedValue(CONTACT_MAX_RETRY_ATTEMPTS) }],
    ['dropped an orphan', { getMessage: vi.fn().mockResolvedValue(null) }],
  ])('counts nothing when the entry changed before it %s', async (_label, overrides) => {
    const deps = makeDeps({
      ...overrides,
      giveUp: vi.fn().mockResolvedValue(false),
      dropOrphan: vi.fn().mockResolvedValue(false),
    });

    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts());
    expect(deps.log.warn).not.toHaveBeenCalled();
  });

  it('skips an id that left the outbox after the run listed it', async () => {
    const deps = makeDeps({ getQueuedAt: vi.fn().mockResolvedValue(null) });

    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts());
    expect(deps.getMessage).not.toHaveBeenCalled();
  });

  it('counts one failure and keeps the entry when the failed send cannot be recorded', async () => {
    const deps = makeDeps({
      deliver: vi.fn().mockResolvedValue(false),
      recordFailure: vi.fn().mockRejectedValue(new Error('redis down')),
    });

    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts(0, 1));
    expect(deps.removePending).not.toHaveBeenCalled();
  });

  it('counts a failure and carries on when one message throws', async () => {
    const deps = makeDeps({
      getPendingIds: vi.fn().mockResolvedValue(['a', 'b']),
      getMessage: vi
        .fn()
        .mockRejectedValueOnce(new Error('redis down'))
        .mockResolvedValueOnce(stored),
    });
    expect(await retryPendingContacts(() => NOW_MS, deps)).toEqual(counts(1, 1));
    expect(deps.log.error).toHaveBeenCalledWith('contact retry failed', {
      requestId: REQUEST_ID,
      msgId: 'a',
    });
  });

  it('stops starting new sends once the start deadline passes and logs what remains', async () => {
    let clock = NOW_MS;
    const deps = makeDeps({
      getPendingIds: vi.fn().mockResolvedValue(['a', 'b', 'c']),
      deliver: vi.fn().mockImplementation(async () => {
        clock += DEADLINE_MS;
        return true;
      }),
    });
    expect(await retryPendingContacts(() => clock, deps)).toEqual(counts(1));
    expect(deps.deliver).toHaveBeenCalledOnce();
    expect(deps.log.warn).toHaveBeenCalledWith('contact retry deadline reached', {
      requestId: REQUEST_ID,
      remaining: 2,
    });
  });

  it('keeps starting sends while the elapsed time stays under the start deadline', async () => {
    let clock = NOW_MS;
    const deps = makeDeps({
      getPendingIds: vi.fn().mockResolvedValue(['a', 'b']),
      deliver: vi.fn().mockImplementation(async () => {
        clock += DEADLINE_MS - 1;
        return true;
      }),
    });
    expect(await retryPendingContacts(() => clock, deps)).toEqual(counts(2));
    expect(deps.log.warn).not.toHaveBeenCalled();
  });
});
