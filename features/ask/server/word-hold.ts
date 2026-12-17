export type WordHold = {
  push(chunk: string): string;
  flush(): string;
};

function trailingWordStart(text: string): number {
  let index = text.length;
  while (index > 0 && !/\s/.test(text.charAt(index - 1))) index -= 1;
  return index;
}

export function createWordHold(): WordHold {
  let held = '';
  return {
    push(chunk) {
      const cut = trailingWordStart(chunk);
      if (cut === 0) {
        held += chunk;
        return '';
      }
      const released = held + chunk.slice(0, cut);
      held = chunk.slice(cut);
      return released;
    },
    flush() {
      const out = held;
      held = '';
      return out;
    },
  };
}
