import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const NAME = 'Visitor';
const EMAIL = 'visitor@example.com';
const MESSAGE = 'hello there';
const KEY = 'made-up-resend-key';
const OTHER_KEY = 'another-made-up-resend-key';
const UUID_BYTES = 16;
const COMPARED_DIGITS = 12;

const idWith = async (secret: string, message = MESSAGE): Promise<string> => {
  const { contactMessageId } = await import('./message-id');
  return contactMessageId(NAME, EMAIL, message, secret);
};

describe('contactMessageId', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', KEY);
  });

  it('keys the id with the Resend key the server holds', async () => {
    const { contactMessageId } = await import('./message-id');

    expect(contactMessageId(NAME, EMAIL, MESSAGE)).toBe(await idWith(KEY));
  });

  it('gives the same message the same id and another message another id', async () => {
    const first = await idWith(KEY);

    expect(await idWith(KEY)).toBe(first);
    expect(await idWith(KEY, `${MESSAGE}!`)).not.toBe(first);
    expect(z.uuid().safeParse(first).success).toBe(true);
  });

  it('cannot be computed by someone who knows the text and not the key', async () => {
    const guess = createHash('sha256')
      .update(JSON.stringify(['contact-message', NAME, EMAIL, MESSAGE]))
      .digest('hex')
      .slice(0, UUID_BYTES);

    const id = await idWith(KEY);

    expect(id.replaceAll('-', '').startsWith(guess.slice(0, COMPARED_DIGITS))).toBe(false);
    expect(await idWith(OTHER_KEY)).not.toBe(id);
  });

  it('gives a random id when there is no key, so repeats never collide', async () => {
    const first = await idWith('');
    const second = await idWith('');

    expect(second).not.toBe(first);
    expect(z.uuid().safeParse(first).success).toBe(true);
    expect(z.uuid().safeParse(second).success).toBe(true);
  });
});
