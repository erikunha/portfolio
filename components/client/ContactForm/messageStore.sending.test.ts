import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMessageStore } from './messageStore';

const LINE = 'Would a call at 14:00 work for you?';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('messageStore while a message is being sent', () => {
  it('reports whether a send is in flight and tells subscribers once per change', () => {
    const store = createMessageStore();
    const listener = vi.fn();
    store.subscribe(listener);

    expect(store.isSending()).toBe(false);
    store.setSending(true);
    store.setSending(true);
    expect(store.isSending()).toBe(true);
    store.setSending(false);

    expect(store.isSending()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('refuses an appended line during the send and takes it once the send ends', () => {
    const store = createMessageStore();
    store.set('Hello');
    store.setSending(true);

    expect(store.append(LINE)).toBe(false);
    expect(store.getSnapshot()).toBe('Hello');

    store.setSending(false);

    expect(store.append(LINE)).toBe(true);
    expect(store.getSnapshot()).toBe(`Hello\n${LINE}`);
  });
});
