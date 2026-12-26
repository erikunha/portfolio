import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTACT_DISCARD } from './outbox';
import { type SubmitDeps, type SubmitInput, type SubmitOutcome, submitContact } from './submit';

const NOW_MS = Date.parse('2026-10-24T02:00:00.000Z');
const RECEIVED_AT = '2026-10-24T02:00:00.000Z';
const SAVE_DEADLINE_MS = 2_000;
const QUEUE_DEADLINE_MS = 3_000;

const input: SubmitInput = {
  msgId: 'req-1',
  requestId: 'req-1',
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  deadlineMs: Number.MAX_SAFE_INTEGER,
};

const savedPayload = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  receivedAt: RECEIVED_AT,
};

function makeDeps(overrides: Partial<SubmitDeps> = {}): SubmitDeps {
  return {
    saveMessage: vi.fn().mockResolvedValue(undefined),
    discardUnlessPending: vi.fn().mockResolvedValue(CONTACT_DISCARD.discarded),
    enqueue: vi.fn().mockResolvedValue(true),
    requeueIfPending: vi.fn().mockResolvedValue(false),
    clearPending: vi.fn().mockResolvedValue(undefined),
    deliver: vi.fn().mockResolvedValue(true),
    now: () => NOW_MS,
    allowUnstoredSend: vi.fn().mockResolvedValue(true),
    log: { warn: vi.fn(), error: vi.fn() },
    ...overrides,
  };
}

describe('submitContact', () => {
  it('stores the message, delivers it and reports sent without queueing', async () => {
    const deps = makeDeps();
    expect(await submitContact(input, deps)).toBe('sent');
    expect(deps.saveMessage).toHaveBeenCalledWith('req-1', savedPayload);
    expect(deps.deliver).toHaveBeenCalledWith('req-1', savedPayload, 'req-1', 10_000);
    expect(deps.enqueue).not.toHaveBeenCalled();
    expect(deps.discardUnlessPending).not.toHaveBeenCalled();
  });

  it('still sends and reports sent when the write throws', async () => {
    const deps = makeDeps({ saveMessage: vi.fn().mockRejectedValue(new Error('kv down')) });
    expect(await submitContact(input, deps)).toBe('sent');
    expect(deps.log.error).toHaveBeenCalledWith('KV write failed', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
    expect(deps.deliver).toHaveBeenCalledWith('req-1', savedPayload, 'req-1', 10_000);
    expect(deps.log.warn).toHaveBeenCalledWith('contact sent without storage', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
    expect(deps.enqueue).not.toHaveBeenCalled();
  });

  it('reports storage_failed when the write and the send fail and the outbox holds no copy', async () => {
    const deps = makeDeps({
      saveMessage: vi.fn().mockRejectedValue(new Error('kv down')),
      deliver: vi.fn().mockResolvedValue(false),
      enqueue: vi.fn().mockRejectedValue(new Error('the message is not stored')),
    });
    expect(await submitContact(input, deps)).toBe('storage_failed');
  });

  it('reports queued when a write that threw had landed and the send fails', async () => {
    const deps = makeDeps({
      saveMessage: vi.fn().mockRejectedValue(new Error('answer lost')),
      deliver: vi.fn().mockResolvedValue(false),
    });
    expect(await submitContact(input, deps)).toBe('queued');
  });

  it('gives the send only the time the request has left after the queue', async () => {
    const deps = makeDeps();
    await submitContact({ ...input, deadlineMs: NOW_MS + 9_000 }, deps);
    expect(deps.deliver).toHaveBeenCalledWith('req-1', savedPayload, 'req-1', 6_000);
  });

  it('queues without sending once only the queue still fits in the request', async () => {
    const deps = makeDeps();
    expect(await submitContact({ ...input, deadlineMs: NOW_MS + 3_000 }, deps)).toBe('queued');
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('does not send without a copy once the allowance is spent', async () => {
    const deps = makeDeps({
      saveMessage: vi.fn().mockRejectedValue(new Error('kv down')),
      allowUnstoredSend: vi.fn().mockResolvedValue(false),
    });
    expect(await submitContact(input, deps)).toBe('storage_failed');
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('spends no allowance while the message is stored', async () => {
    const deps = makeDeps();
    await submitContact(input, deps);
    expect(deps.allowUnstoredSend).not.toHaveBeenCalled();
  });

  it('spends no allowance when the request has no time left to send', async () => {
    const deps = makeDeps({
      saveMessage: vi.fn().mockRejectedValue(new Error('kv down')),
      enqueue: vi.fn().mockRejectedValue(new Error('the message is not stored')),
    });
    expect(await submitContact({ ...input, deadlineMs: NOW_MS + 3_000 }, deps)).toBe(
      'storage_failed',
    );
    expect(deps.allowUnstoredSend).not.toHaveBeenCalled();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('queues the message for retry when delivery fails', async () => {
    const deps = makeDeps({ deliver: vi.fn().mockResolvedValue(false) });
    expect(await submitContact(input, deps)).toBe('queued');
    expect(deps.enqueue).toHaveBeenCalledWith('req-1', RECEIVED_AT);
    expect(deps.discardUnlessPending).not.toHaveBeenCalled();
  });

  it('removes the stored message and logs when the outbox is full', async () => {
    const deps = makeDeps({
      deliver: vi.fn().mockResolvedValue(false),
      enqueue: vi.fn().mockResolvedValue(false),
    });
    expect(await submitContact(input, deps)).toBe('outbox_failed');
    expect(deps.log.warn).toHaveBeenCalledWith('contact outbox full', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
    expect(deps.discardUnlessPending).toHaveBeenCalledWith('req-1');
  });

  it('removes the stored message and logs when the outbox write throws', async () => {
    const deps = makeDeps({
      deliver: vi.fn().mockResolvedValue(false),
      enqueue: vi.fn().mockRejectedValue(new Error('redis down')),
    });
    expect(await submitContact(input, deps)).toBe('outbox_failed');
    expect(deps.log.error).toHaveBeenCalledWith('contact outbox write failed', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
    expect(deps.discardUnlessPending).toHaveBeenCalledWith('req-1');
  });

  it('still reports outbox_failed when the cleanup delete throws', async () => {
    const deps = makeDeps({
      deliver: vi.fn().mockResolvedValue(false),
      enqueue: vi.fn().mockResolvedValue(false),
      discardUnlessPending: vi.fn().mockRejectedValue(new Error('del failed')),
    });
    expect(await submitContact(input, deps)).toBe('outbox_failed');
    expect(deps.log.error).toHaveBeenCalledWith('contact message cleanup failed', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
  });
});

const silent = () => new Promise<never>(() => undefined);

async function decidedAfter(pending: Promise<SubmitOutcome>, ms: number) {
  let outcome: SubmitOutcome | undefined;
  void pending.then((value) => {
    outcome = value;
  });
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(outcome).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  return outcome;
}

const HUNG_QUEUE_STEPS: { step: string; deps: Partial<SubmitDeps> }[] = [
  { step: 'joining the outbox', deps: { enqueue: vi.fn(silent) } },
  {
    step: 'checking the outbox',
    deps: {
      enqueue: vi.fn().mockRejectedValue(new Error('lost')),
      requeueIfPending: vi.fn(silent),
    },
  },
  {
    step: 'discarding the message',
    deps: { enqueue: vi.fn().mockResolvedValue(false), discardUnlessPending: vi.fn(silent) },
  },
];

describe('submitContact against a silent store', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives up on the write after 2 seconds', async () => {
    vi.useFakeTimers();
    const deps = makeDeps({
      saveMessage: vi.fn(silent),
      deliver: vi.fn().mockResolvedValue(false),
      enqueue: vi.fn().mockRejectedValue(new Error('the message is not stored')),
    });

    const outcome = await decidedAfter(submitContact(input, deps), SAVE_DEADLINE_MS);

    expect(outcome).toBe('storage_failed');
    expect(deps.log.error).toHaveBeenCalledWith('KV write failed', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(HUNG_QUEUE_STEPS)('gives up on the outbox after 3 seconds when $step', async (hung) => {
    vi.useFakeTimers();
    const deps = makeDeps({ deliver: vi.fn().mockResolvedValue(false), ...hung.deps });

    const outcome = await decidedAfter(submitContact(input, deps), QUEUE_DEADLINE_MS);

    expect(outcome).toBe('outbox_failed');
    expect(deps.log.error).toHaveBeenCalledWith('contact outbox deadline reached', {
      requestId: 'req-1',
      msgId: 'req-1',
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
