import { describe, expect, it } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';

const messageOnly = (message: string) => errorFingerprint({ message });
const framed = (...stack: string[]) => errorFingerprint({ message: 'm', stack: stack.join('\n') });
const FIRST_UUID = '3f2a9c1e-7bde-4a1f-b2cd-9e8f7a6b5c4d';
const HOSTILE_STACK_LENGTH = 16_000;
const HOSTILE_BOUND_MS = 100;
const LONG_LINE_LENGTH = 64_000;

describe('errorFingerprint groups the occurrences of one error', () => {
  it.each([
    [
      'uuids with letters in every block',
      `Session ${FIRST_UUID} expired`,
      'Session c0ffee12-abcd-4cde-bf01-fedcba987654 expired',
    ],
    [
      'a uuid with and without dashes',
      `Session ${FIRST_UUID} expired`,
      'Session c0ffee12abcd4cdebf01fedcba987654 expired',
    ],
    ['hex ids without digits', 'commit deadbeefcafe is missing', 'commit facefeedbabe is missing'],
    ['spacing and line breaks', 'Request failed:\n\n   timeout', 'Request failed: timeout'],
    ['surrounding space and letter case', '  Network Error \n', 'network error'],
    ['text past the first 200 characters', `${'x'.repeat(200)} first`, `${'x'.repeat(200)} second`],
  ])('that differ only in %s', (_name, first, second) => {
    expect(messageOnly(first)).toBe(messageOnly(second));
  });

  it.each([
    ['a record id', 'Order 4821 not found', 'Order not found'],
    ['a session id', `Session ${FIRST_UUID} expired`, 'Session expired'],
  ])('but keeps a message that names %s apart from one that names none', (_name, named, bare) => {
    expect(messageOnly(named)).not.toBe(messageOnly(bare));
  });

  it('whose frames differ only in indentation', () => {
    expect(framed('    at render (https://erikunha.dev/a.js:1:2)')).toBe(
      framed('  at   render (https://erikunha.dev/a.js:1:2)  '),
    );
  });

  it('whose frames differ only in scheme, port and position', () => {
    expect(framed('    at render (http://localhost:3000/chunks/app.js:10:20)')).toBe(
      framed('    at render (https://erikunha.dev/chunks/app.js:99:1)'),
    );
  });

  it.each([
    ['an at sign', 'no "@context" for order'],
    ['the word at', 'failed at checkout for order'],
    ['an email address', 'cannot notify ana@example.com about order'],
  ])('whose stack header repeats a message with %s and a changing id', (_name, text) => {
    const occurrence = (order: number) =>
      errorFingerprint({
        message: `${text} ${order}`,
        stack: `Error: ${text} ${order}\n    at render (https://erikunha.dev/a.js:1:2)`,
      });
    expect(occurrence(4821)).toBe(occurrence(977));
  });

  it('but still reads a Safari frame of native code', () => {
    const caller = 'render@https://erikunha.dev/a.js:1:2';
    expect(framed('forEach@[native code]', caller)).not.toBe(framed('map@[native code]', caller));
  });

  it.each([
    ['eval', 'anonymous@https://erikunha.dev/a.js line 2 > eval:1:1'],
    ['Function', '@moz-extension://abc/c.js line 3 > Function:1:1'],
  ])('and reads a Firefox %s frame', (_name, frame) => {
    expect(framed(frame)).not.toBe(messageOnly('m'));
  });

  it.each(['@', 'a@', '@a:', '@ line 1 > a', '@:1'])(
    'and reads a hostile stack of %j in linear time',
    (unit) => {
      const stack = unit.repeat(Math.ceil(HOSTILE_STACK_LENGTH / unit.length));
      const startedAt = performance.now();
      errorFingerprint({ message: 'm', stack });
      expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BOUND_MS);
    },
  );

  it('and reads one very long run of positions in linear time', () => {
    const stack = `    at https://a/${':1'.repeat(LONG_LINE_LENGTH / 2)}x`;
    const startedAt = performance.now();
    errorFingerprint({ message: 'm', stack });
    expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BOUND_MS);
  });
});
