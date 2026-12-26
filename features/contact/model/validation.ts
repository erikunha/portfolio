import 'server-only';

import { z } from 'zod';

import { CONTACT_EMAIL_PATTERN, CONTACT_LIMITS, cleanContactName } from '@/content/contact-rules';

export const ContactSchema = z.object({
  name: z
    .string()
    .overwrite(cleanContactName)
    .min(CONTACT_LIMITS.nameMin)
    .max(CONTACT_LIMITS.nameMax),
  email: z.string().trim().max(CONTACT_LIMITS.emailMax).regex(CONTACT_EMAIL_PATTERN),
  message: z.string().trim().min(CONTACT_LIMITS.messageMin).max(CONTACT_LIMITS.messageMax),
  hp_check: z.string().optional(),
});

export function isHoneypotTripped(body: { hp_check?: unknown }): boolean {
  return typeof body.hp_check === 'string' && body.hp_check.trim().length > 0;
}
