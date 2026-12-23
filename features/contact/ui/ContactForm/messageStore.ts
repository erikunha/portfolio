import { createListeners } from '@/lib/state/listeners';

const LINE_BREAK = '\n';

export function createMessageStore() {
  let message = '';
  let fieldId: string | null = null;
  let sending = false;
  const listeners = createListeners();

  function notify(): void {
    listeners.notify();
  }

  function write(next: string): void {
    if (next === message) return;
    message = next;
    notify();
  }

  return {
    subscribe: listeners.subscribe,
    getSnapshot: (): string => message,
    getServerSnapshot: (): string => '',
    getFieldId: (): string | null => fieldId,
    isSending: (): boolean => sending,
    setSending(next: boolean): void {
      if (next === sending) return;
      sending = next;
      notify();
    },
    bindField(id: string): () => void {
      fieldId = id;
      notify();
      return () => {
        if (fieldId !== id) return;
        fieldId = null;
        notify();
      };
    },
    set: write,
    seed(typed: string): void {
      if (typed === '' || typed === message) return;
      write(message === '' ? typed : `${typed}${LINE_BREAK}${message}`);
    },
    append(line: string): boolean {
      if (sending || message.includes(line)) return false;
      if (message.trim() === '') write(line);
      else write(`${message}${message.endsWith(LINE_BREAK) ? '' : LINE_BREAK}${line}`);
      return true;
    },
    reset: () => write(''),
  };
}

export type MessageStore = ReturnType<typeof createMessageStore>;

export const messageStore: MessageStore = createMessageStore();
