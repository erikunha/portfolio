import { describe, expect, it } from 'vitest';
import { CONTACT_EMAIL_PATTERN } from '@/content/contact-rules';
import { ContactSchema } from '@/features/contact/model/validation';

describe('contact email rule', () => {
  const ADDRESSES = [
    ['visitor@example.com', true],
    ['first.last+tag@sub.example.co', true],
    ['no-at-sign.example.com', false],
    ['two@@example.com', false],
    ['space @example.com', false],
    ['nodomain@', false],
    ['trailing.dot.@example.com', false],
    ['a@b', false],
  ] as const;

  it.each(ADDRESSES)('client and server agree on %s', (address, valid) => {
    expect(CONTACT_EMAIL_PATTERN.test(address)).toBe(valid);
    const parsed = ContactSchema.safeParse({
      name: 'Visitor',
      email: address,
      message: 'A long enough message',
    });
    expect(parsed.success).toBe(valid);
  });
});
