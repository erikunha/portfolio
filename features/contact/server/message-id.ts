import 'server-only';

import { createHmac, hkdfSync, randomUUID } from 'node:crypto';

import { env } from '@/lib/env';

const ID_DOMAIN = 'contact-message';
const ID_KEY_LABEL = 'contact-message-id';
const ID_KEY_BYTES = 32;
const DIGEST = 'sha256';
const UUID_BYTES = 16;
const VERSION_BYTE = 6;
const VERSION_KEPT_BITS = 0x0f;
const VERSION_CUSTOM = 0x80;
const VARIANT_BYTE = 8;
const VARIANT_KEPT_BITS = 0x3f;
const VARIANT_RFC = 0x80;
const UUID_GROUPS = /^(.{8})(.{4})(.{4})(.{4})(.{12})$/;

function resendKey(): string | undefined {
  try {
    return env.RESEND_API_KEY;
  } catch {
    return undefined;
  }
}

export function contactMessageId(
  name: string,
  email: string,
  message: string,
  secret = resendKey(),
): string {
  if (!secret) return randomUUID();
  const key = Buffer.from(hkdfSync(DIGEST, secret, '', ID_KEY_LABEL, ID_KEY_BYTES));
  const bytes = createHmac(DIGEST, key)
    .update(JSON.stringify([ID_DOMAIN, name, email, message]))
    .digest()
    .subarray(0, UUID_BYTES);
  bytes.writeUInt8(
    (bytes.readUInt8(VERSION_BYTE) & VERSION_KEPT_BITS) | VERSION_CUSTOM,
    VERSION_BYTE,
  );
  bytes.writeUInt8((bytes.readUInt8(VARIANT_BYTE) & VARIANT_KEPT_BITS) | VARIANT_RFC, VARIANT_BYTE);
  return bytes.toString('hex').replace(UUID_GROUPS, '$1-$2-$3-$4-$5');
}
