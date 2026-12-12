import { describe, expect, it } from 'vitest';
import { LONE_LINE_MAX_CHARS, splitTail } from './keep-tail';

describe('splitTail never leaves a tail that fits a lone line', () => {
  it('extends a number and its unit to the word before', () => {
    expect(splitTail('de 2,5 s para 1,3 s')).toEqual({ head: 'de 2,5 s', tail: 'para 1,3 s' });
  });

  it('keeps a tail longer than the lone-line limit at two words', () => {
    expect(splitTail('em 1,3 casos').tail.length).toBeGreaterThan(LONE_LINE_MAX_CHARS);
    expect(splitTail('API de relatórios, ajuste −95%').tail).toBe('ajuste −95%');
  });
});
