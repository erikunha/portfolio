import { fc, test } from '@fast-check/vitest';
import { expect, it } from 'vitest';
import { EMAIL_PLACEHOLDER, PHONE_PLACEHOLDER, redactPii } from './redact-pii';

const email = fc
  .string({ unit: fc.constantFrom('a', 'b', 'c', '0', '1'), minLength: 1 })
  .map((local) => `${local}@b.c`);
const phone = fc
  .array(fc.integer({ min: 0, max: 9 }), { minLength: 10, maxLength: 15 })
  .map((digits) => digits.join(''));
const text = fc.string({ unit: 'binary', maxLength: 128 });
const input = fc
  .array(fc.oneof(email, phone, text), { maxLength: 16 })
  .map((parts) => parts.join(' / '));
const minimumMatchLength = 'a@b.c'.length;
const maximumPlaceholderLength = Math.max(EMAIL_PLACEHOLDER.length, PHONE_PLACEHOLDER.length);

test.prop([input])('redaction is idempotent', (value) => {
  const redacted = redactPii(value);
  expect(redactPii(redacted)).toBe(redacted);
});

test.prop([input])('redaction grows by at most the placeholder bound', (value) => {
  expect(redactPii(value).length).toBeLessThanOrEqual(
    Math.floor((value.length * maximumPlaceholderLength) / minimumMatchLength),
  );
});

test.prop([email, phone])(
  'redacts generated contact details using the expected placeholders',
  (address, number) => {
    expect(redactPii(`${address} / ${number}`)).toBe(`${EMAIL_PLACEHOLDER} / ${PHONE_PLACEHOLDER}`);
  },
);

it.each([
  ['', ''],
  ['a@b.c / 0000000000', `${EMAIL_PLACEHOLDER} / ${PHONE_PLACEHOLDER}`],
])('redacts %j once', (value, expected) => {
  expect(redactPii(value)).toBe(expected);
  expect(redactPii(expected)).toBe(expected);
});
