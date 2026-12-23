import { describe, expect, it } from 'vitest';
import { reportOrigin } from '@/lib/log/report-origin';

const HOSTILE_STACK_LENGTH = 16_000;
const HOSTILE_BOUND_MS = 100;
const LONG_LINE_LENGTH = 64_000;

describe('reportOrigin with a message header in the stack', () => {
  it('does not read an at sign in the header as a frame of the site', () => {
    const stack = [
      'TypeError: undefined is not an object (evaluating \'r["@context"].toLowerCase\')',
      '    at chrome-extension://abcdef/content.js:1:2',
    ].join('\n');
    expect(reportOrigin({ stack })).toBe('foreign');
  });

  it.each([
    'anonymous@moz-extension://abc/a.js line 2 > eval:1:1',
    '@moz-extension://abc/c.js line 3 > Function:1:1',
  ])('tags a foreign Firefox eval frame: %s', (stack) => {
    expect(reportOrigin({ stack })).toBe('foreign');
  });

  it.each([
    'f@https://www.erikunha.dev/x.wasm:wasm-function[1]:0x2a\ng@chrome-extension://a/c.js:1:2',
    'eval code@\nf@moz-extension://a/c.js:1:2',
  ])('counts a site frame that has no line and column: %j', (stack) => {
    expect(reportOrigin({ stack })).toBeUndefined();
  });

  it('tags a masked extension frame that has no line and column', () => {
    expect(reportOrigin({ stack: 'global code@webkit-masked-url://hidden/' })).toBe('foreign');
  });

  it.each(['@', 'a@', '@a:', '@ line 1 > a', '@:1'])(
    'reads a hostile stack of %j in linear time',
    (unit) => {
      const stack = unit.repeat(Math.ceil(HOSTILE_STACK_LENGTH / unit.length));
      const startedAt = performance.now();
      reportOrigin({ stack });
      expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BOUND_MS);
    },
  );

  it('reads one very long frame without a url in linear time', () => {
    const stack = `at ${'a'.repeat(LONG_LINE_LENGTH)}`;
    const startedAt = performance.now();
    reportOrigin({ stack });
    expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BOUND_MS);
  });
});
