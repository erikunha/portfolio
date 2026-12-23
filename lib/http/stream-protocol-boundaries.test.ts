import { expect, it } from 'vitest';
import { createStreamDecoder, parseRetryAfter, retryAfterSeconds } from './stream-protocol';

it('preserves a leading Unicode character even when its bytes arrive separately', () => {
  const decoder = createStreamDecoder();
  const bytes = new TextEncoder().encode('\uFEFFanswer');
  const first = decoder.decode(bytes.slice(0, 1), { stream: true });
  expect(first + decoder.decode(bytes.slice(1))).toBe('\uFEFFanswer');
});

it('accepts padded positive retry delays but rejects zero', () => {
  expect(parseRetryAfter(' 42 ')).toBe(42);
  expect(parseRetryAfter('0')).toBeNull();
});

it('omits the retry delay when the reset time is not finite', () => {
  expect(retryAfterSeconds(Number.POSITIVE_INFINITY, 0)).toBeNull();
});
