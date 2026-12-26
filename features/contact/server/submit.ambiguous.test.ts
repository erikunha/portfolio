import { describe, expect, it, vi } from 'vitest';
import { CONTACT_DISCARD, type ContactDiscard } from './outbox';
import { type SubmitDeps, type SubmitInput, submitContact } from './submit';

const NOW_MS = Date.parse('2026-10-24T02:00:00.000Z');
const MSG_ID = 'req-1';

const input: SubmitInput = {
  msgId: MSG_ID,
  requestId: MSG_ID,
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Hello',
  deadlineMs: Number.MAX_SAFE_INTEGER,
};

function failedDeliveryStore() {
  const messages = new Map<string, unknown>();
  const pending = new Set<string>();
  const deps: SubmitDeps = {
    saveMessage: async (msgId, payload) => {
      messages.set(msgId, payload);
    },
    discardUnlessPending: vi.fn(async (msgId: string): Promise<ContactDiscard> => {
      if (pending.has(msgId)) return CONTACT_DISCARD.pending;
      messages.delete(msgId);
      return CONTACT_DISCARD.discarded;
    }),
    enqueue: async (msgId) => {
      pending.add(msgId);
      return true;
    },
    requeueIfPending: async (msgId) => pending.has(msgId),
    clearPending: async (msgId) => {
      pending.delete(msgId);
    },
    deliver: async () => false,
    now: () => NOW_MS,
    allowUnstoredSend: async () => true,
    log: { warn: vi.fn(), error: vi.fn() },
  };
  return { messages, pending, deps };
}

describe('submitContact after an outbox write with an unknown outcome', () => {
  it('answers queued and keeps the stored message when the write landed before the error', async () => {
    const store = failedDeliveryStore();
    const deps: SubmitDeps = {
      ...store.deps,
      enqueue: async (msgId) => {
        store.pending.add(msgId);
        throw new Error('response lost after the write');
      },
    };

    expect(await submitContact(input, deps)).toBe('queued');
    expect([...store.pending]).toEqual([MSG_ID]);
    expect(store.messages.has(MSG_ID)).toBe(true);
    expect(deps.log.error).toHaveBeenCalledWith('contact outbox write failed', {
      requestId: MSG_ID,
      msgId: MSG_ID,
    });
  });

  it('deletes the stored message once the outbox confirms the id is not pending', async () => {
    const store = failedDeliveryStore();
    const deps: SubmitDeps = {
      ...store.deps,
      enqueue: async () => {
        throw new Error('write refused');
      },
    };

    expect(await submitContact(input, deps)).toBe('outbox_failed');
    expect([...store.messages.keys()]).toEqual([]);
    expect(deps.discardUnlessPending).toHaveBeenCalledWith(MSG_ID);
  });

  it('keeps the stored message recoverable when the outbox state cannot be read', async () => {
    const store = failedDeliveryStore();
    const deps: SubmitDeps = {
      ...store.deps,
      enqueue: async (msgId) => {
        store.pending.add(msgId);
        throw new Error('response lost after the write');
      },
      requeueIfPending: async () => {
        throw new Error('redis down');
      },
    };

    expect(await submitContact(input, deps)).toBe('outbox_failed');
    expect(store.messages.has(MSG_ID)).toBe(true);
    expect(deps.log.error).toHaveBeenCalledWith('contact outbox state unknown', {
      requestId: MSG_ID,
      msgId: MSG_ID,
    });
  });
});
