import { describe, expect, it, vi } from 'vitest';
import { type RetryDeps, retryPendingContacts } from '@/features/contact/server/retry';

const failingRead = async (): Promise<never> => {
  throw new Error('store down');
};

function depsWith(reads: Partial<RetryDeps>): RetryDeps {
  return {
    requestId: 'request',
    getPendingIds: async () => ['message-1'],
    getQueuedAt: async () => Date.now(),
    getMessage: async () => null,
    getFailures: async () => 0,
    recordFailure: async () => true,
    giveUp: async () => true,
    dropOrphan: async () => true,
    removePending: async () => undefined,
    deliver: async () => true,
    log: { warn: vi.fn(), error: vi.fn() },
    ...reads,
  };
}

describe('contact retry reads', () => {
  it('requests the message and failure count before either read finishes', async () => {
    const message = Promise.withResolvers<null>();
    const failures = Promise.withResolvers<number>();
    const getMessage = vi.fn(() => message.promise);
    const getFailures = vi.fn(() => failures.promise);
    const running = retryPendingContacts(Date.now, depsWith({ getMessage, getFailures }));

    await new Promise<void>((resolve) => setImmediate(resolve));
    const requests = [getMessage.mock.calls.length, getFailures.mock.calls.length];
    message.resolve(null);
    failures.resolve(0);
    await running;

    expect(requests).toEqual([1, 1]);
  });

  it('ignores a failed failure count for an entry with no message', async () => {
    const deps = depsWith({ getFailures: failingRead });

    const counts = await retryPendingContacts(Date.now, deps);

    expect(counts.failed).toBe(0);
    expect(deps.log.error).not.toHaveBeenCalled();
  });

  it('counts a failed read that the decision needs', async () => {
    const counts = await retryPendingContacts(Date.now, depsWith({ getMessage: failingRead }));

    expect(counts.failed).toBe(1);
  });
});
