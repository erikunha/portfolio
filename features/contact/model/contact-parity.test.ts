import { describe, expect, it } from 'vitest';

import { CONTACT_FIELD, type ContactField } from '@/content/contact-rules';
import { ContactSchema } from '@/features/contact/model/validation';
import { FIELD_CHECKS } from '@/features/contact/ui/ContactForm/contact-form-checks';

const { NAME, EMAIL, MESSAGE } = CONTACT_FIELD;
const a = (count: number) => 'a'.repeat(count);

const CASES: readonly (readonly [ContactField, string, string, boolean])[] = [
  [NAME, 'empty', '', false],
  [NAME, 'spaces only', '   ', false],
  [NAME, '1 character', 'A', true],
  [NAME, '120 characters', a(120), true],
  [NAME, '121 characters', a(121), false],
  [NAME, '120 characters inside spaces', ` ${a(120)} `, true],
  [NAME, 'a tab', 'Ana\tMaria', true],
  [NAME, 'accents and an apostrophe', "Zoë O'Brien-Çelik", true],
  [NAME, 'a carriage return', 'Visitor\rBcc: x', true],
  [NAME, 'a unicode line separator', 'Visitor\u2028x', true],
  [EMAIL, 'a plain address', 'visitor@example.com', true],
  [EMAIL, 'an address inside spaces', ' visitor@example.com ', true],
  [EMAIL, 'no domain', 'visitor@', false],
  [EMAIL, '254 characters', `${a(242)}@example.com`, true],
  [EMAIL, '255 characters', `${a(243)}@example.com`, false],
  [MESSAGE, '9 characters', a(9), false],
  [MESSAGE, '10 characters', a(10), true],
  [MESSAGE, '2000 characters', a(2000), true],
  [MESSAGE, '2001 characters', a(2001), false],
  [MESSAGE, '9 characters after spaces', `   ${a(9)}`, false],
  [MESSAGE, 'two lines', 'line one\nline two', true],
];

describe('contact rules on the form and on the server', () => {
  it.each(CASES)('agree on %s with %s', (field, _label, value, accepted) => {
    expect({
      form: FIELD_CHECKS[field](value),
      server: ContactSchema.shape[field].safeParse(value).success,
    }).toEqual({ form: accepted, server: accepted });
  });
});
