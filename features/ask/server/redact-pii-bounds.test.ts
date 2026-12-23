import { describe, expect, it } from 'vitest';
import { EMAIL_PLACEHOLDER, redactPii } from '@/features/ask/server/redact-pii';

const ADVERSARIAL_LENGTH = 8_192;
const TIME_BOUND_MS = 100;

const ADVERSARIAL_INPUTS: readonly (readonly [string, string])[] = [
  ['one long local-part run with no at sign', 'a'.repeat(ADVERSARIAL_LENGTH)],
  ['dotted local-part run with no at sign', 'a.'.repeat(ADVERSARIAL_LENGTH / 2)],
  ['hyphen-separated digits', '1-'.repeat(ADVERSARIAL_LENGTH / 2)],
  ['letters then an unfinished domain', `${'a'.repeat(ADVERSARIAL_LENGTH)}@b`],
  ['apostrophe-separated run with no at sign', "a'".repeat(ADVERSARIAL_LENGTH / 2)],
  ['bracketed digit groups', '(11)'.repeat(ADVERSARIAL_LENGTH / 4)],
];

describe('redactPii cost on adversarial input', () => {
  it.each(ADVERSARIAL_INPUTS)('stays under the time bound for %s', (_label, input) => {
    const startedAt = performance.now();
    redactPii(input);
    expect(performance.now() - startedAt).toBeLessThan(TIME_BOUND_MS);
  });

  it('still redacts an address that follows a very long run of unrelated text', () => {
    const out = redactPii(`${'a '.repeat(ADVERSARIAL_LENGTH / 2)}jane@example.com`);
    expect(out).not.toContain('jane@example.com');
    expect(out.endsWith(EMAIL_PLACEHOLDER)).toBe(true);
  });

  it('redacts the whole local part of a very long address', () => {
    const local = 'x'.repeat(300);
    const out = redactPii(`write to ${local}@example.com now`);
    expect(out).toBe(`write to ${EMAIL_PLACEHOLDER} now`);
  });
});

const HOSTILE_LENGTH = 32_000;
const HOSTILE_BOUND_MS = 250;

describe('redactPii cost grows linearly', () => {
  it.each([
    '1-',
    '1 ',
    '(1',
    '1%20',
    '1 / ',
    '123456789 / ',
    '2019 ',
    '100 000 ',
    '1.0.0 ',
    '2024-01-01 ',
    '00000000-0000-',
    '100 / ',
    '1/',
    '1_',
    '1  -  ',
    '1a',
    "'",
    "a'",
    '@',
    'a@',
    'a%40',
    'a@1.',
    'a.',
    '%40',
    '+',
    '(',
    '1*',
    '1 * ',
    '01/02/2019 ',
    '01/2019 ',
    '12/31/2019 ',
    '2019/01/02/',
    '10000000 ',
    '20190102 ',
    '1 000 000 - ',
    '1_000',
    '20240101_120000 ',
  ])('stays under the time bound on 32,000 characters of %j', (unit) => {
    const run = unit.repeat(Math.ceil(HOSTILE_LENGTH / unit.length));
    for (const tail of ['', '123', 'x']) {
      const startedAt = performance.now();
      redactPii(run + tail);
      expect(performance.now() - startedAt, `tail ${tail}`).toBeLessThan(HOSTILE_BOUND_MS);
    }
  });
});
