import { describe, expect, it } from 'vitest';
import { codeTailStart, SHORT_TAIL_MAX_CHARS } from './keep-tail';

describe('codeTailStart', () => {
  it('starts the tail at the last two words, separator included, when the last word is short', () => {
    const line = '      return timer(backoff + jitter);';
    expect(line.slice(codeTailStart(line))).toBe('+ jitter);');
  });

  it('binds more than a short token of a long last word so a wrap cannot strand its end', () => {
    const line = 'type Op<T> = MonoTypeOperatorFunction<T>;';
    const tail = line.slice(codeTailStart(line));
    expect(tail.length).toBeGreaterThan(SHORT_TAIL_MAX_CHARS);
    expect(line.endsWith(tail)).toBe(true);
  });

  it('counts back from the end of a long line that has no space', () => {
    const line = 'observableFactory';
    expect(line.slice(codeTailStart(line))).toBe('leFactory');
  });

  it('takes the same nine characters when the last word is long', () => {
    const line = 'return observableFactory';
    expect(line.slice(codeTailStart(line))).toBe('leFactory');
  });

  it('takes a whole line shorter than the tail bound', () => {
    expect(codeTailStart('});')).toBe(0);
  });
});
