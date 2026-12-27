import { z } from 'zod';

const ConversationIdSchema = z.uuidv4().toLowerCase();

const StoredConversationIdSchema = z.uuid().toLowerCase();

function parsedBy(schema: z.ZodType<string>, value: unknown): string | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseConversationId(value: unknown): string | null {
  return parsedBy(ConversationIdSchema, value);
}

export function parseStoredConversationId(value: unknown): string | null {
  return parsedBy(StoredConversationIdSchema, value);
}
