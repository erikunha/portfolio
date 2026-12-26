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

function outboxWithLaggingRead() {
  const messages = new Map<string, unknown>();
  const pending = new Set<string>();
  const discardUnlessPending = vi.fn(async (msgId: string): Promise<ContactDiscard> => {
    if (pending.has(msgId)) return CONTACT_DISCARD.pending;
    messages.delete(msgId);
    return CONTACT_DISCARD.discarded;
  });
  const deps: SubmitDeps = {
    saveMessage: async (msgId, payload) => {
      messages.set(msgId, payload);
    },
    discardUnlessPending,
    enqueue: async (msgId) => {
      pending.add(msgId);
      throw new Error('response lost after the write');
    },
    requeueIfPending: async () => false,
    clearPending: async (msgId) => {
      pending.delete(msgId);
    },
    deliver: async () => false,
    now: () => NOW_MS,
    allowUnstoredSend: async () => true,
    log: { warn: vi.fn(), error: vi.fn() },
  };
  return { messages, pending, deps, discardUnlessPending };
}

describe('submitContact cleanup decided on the primary', () => {
  it('answers queued and keeps the message when a stale read missed an id the cleanup finds pending', async () => {
    const store = outboxWithLaggingRead();

    expect(await submitContact(input, store.deps)).toBe('queued');
    expect(store.messages.has(MSG_ID)).toBe(true);
    expect([...store.pending]).toEqual([MSG_ID]);
    expect(store.discardUnlessPending).toHaveBeenCalledWith(MSG_ID);
  });

  it('answers outbox_failed once the cleanup discarded the message of an id that is not pending', async () => {
    const store = outboxWithLaggingRead();
    const deps: SubmitDeps = { ...store.deps, enqueue: async () => false };

    expect(await submitContact(input, deps)).toBe('outbox_failed');
    expect([...store.messages.keys()]).toEqual([]);
    expect(store.discardUnlessPending).toHaveBeenCalledWith(MSG_ID);
  });
});
