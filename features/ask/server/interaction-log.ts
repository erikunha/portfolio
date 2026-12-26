import 'server-only';

import { redactPii } from '@/features/ask/server/redact-pii';
import { parseConversationId } from '@/features/ask/wire/conversation-id';
import type { AskFailureReason } from '@/features/ask/wire/failure-reason';
import type { AskInteractionStatus, PostHocVerdict } from '@/features/ask/wire/types';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { withoutCredentials } from '@/lib/log/redact';
import { getRedis, isRedisNotConfigured } from '@/lib/redis/redis';
import { noteRedisSkipped } from '@/lib/redis/redis-skip-notice';
import { MS_PER_SECOND, utcDay } from '@/lib/time/time';

const SECONDS_PER_DAY = 24 * 60 * 60;
const MS_PER_DAY = SECONDS_PER_DAY * MS_PER_SECOND;
const ASK_KV_TTL_DAYS = 90;
const ISO_DATE_LENGTH = 10;
const LOGGED_QUESTION_CHARS = 500;
const LOGGED_ANSWER_CHARS = 1000;
export const ASK_KV_TTL_S = ASK_KV_TTL_DAYS * SECONDS_PER_DAY;

export function askLogKey(date: string, requestId: string): string {
  return `ask:log:${date}:${requestId}`;
}

const CONVERSATION_MEMBER_PATTERN = /^ask:(?:log:\d{4}-\d{2}-\d{2}|conv-of):[0-9a-f-]{36}$/;

const FORGOTTEN_TTL_S = 10 * 60;

function askForgottenKey(id: string): string {
  return `ask:forgotten:${id}`;
}

export async function markForgotten(ids: readonly string[]): Promise<void> {
  const tx = getRedis().multi();
  for (const id of ids) tx.set(askForgottenKey(id), 1, { ex: FORGOTTEN_TTL_S });
  await tx.exec();
}

async function wasForgotten(requestId: string, ids: readonly string[]): Promise<boolean> {
  try {
    const marks = await getRedis().mget<unknown[]>(...ids.map(askForgottenKey));
    return marks.some((mark) => mark !== null && mark !== undefined);
  } catch (err) {
    log.error('forget mark read failed, the written turn may outlive a forget', {
      requestId,
      error: describeError(err),
    });
    return false;
  }
}

export function askConversationKey(conversationId: string): string {
  return `ask:conv:${conversationId}`;
}

export function askTurnLinkKey(requestId: string): string {
  return `ask:conv-of:${requestId}`;
}

export async function linkAskTurn(
  requestId: string,
  conversationId: string | undefined,
): Promise<void> {
  if (conversationId === undefined) return;
  try {
    const link = askTurnLinkKey(requestId);
    const index = askConversationKey(conversationId);
    const tx = getRedis().multi();
    tx.set(link, JSON.stringify({ conversationId }), { ex: ASK_KV_TTL_S });
    tx.sadd(index, link);
    tx.expire(index, ASK_KV_TTL_S);
    await tx.exec();
  } catch (err) {
    if (isRedisNotConfigured(err)) return noteRedisSkipped();
    log.error('ask conversation link write failed', { requestId, error: describeError(err) });
  }
}

export function isConversationMember(key: unknown): key is string {
  return typeof key === 'string' && CONVERSATION_MEMBER_PATTERN.test(key);
}

function decodeStored(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function storedConversationId(values: readonly unknown[]): string | null {
  for (const value of values) {
    const decoded = decodeStored(value);
    if (typeof decoded !== 'object' || decoded === null) continue;
    const conversationId = parseConversationId(
      (decoded as { conversationId?: unknown }).conversationId,
    );
    if (conversationId !== null) return conversationId;
  }
  return null;
}

export function askLogDatesInTtl(now: Date): string[] {
  const dayCount = Math.ceil(ASK_KV_TTL_S / SECONDS_PER_DAY) + 1;
  return Array.from({ length: dayCount }, (_unused, daysAgo) =>
    utcDay(new Date(now.getTime() - daysAgo * MS_PER_DAY)),
  );
}

export type { AskInteractionStatus } from '@/features/ask/wire/types';

export type AskInteraction = {
  requestId: string;
  ts: string;
  question: string;
  answer: string;
  inputTokens: number;
  outputTokens: number;
  tokensEstimated?: true;
  durationMs: number;
  status: AskInteractionStatus;
  reason?: AskFailureReason;
  guard?: PostHocVerdict;
  conversationId?: string;
};

function cleanedVisitorText(text: string): string {
  return redactPii(withoutCredentials(text));
}

export async function persistAskInteraction(interaction: AskInteraction): Promise<void> {
  const today = interaction.ts.slice(0, ISO_DATE_LENGTH);
  const key = askLogKey(today, interaction.requestId);
  const record = {
    ...interaction,
    question: cleanedVisitorText(interaction.question).slice(0, LOGGED_QUESTION_CHARS),
    answer: cleanedVisitorText(interaction.answer).slice(0, LOGGED_ANSWER_CHARS),
  };
  const { conversationId } = interaction;
  try {
    if (conversationId === undefined) {
      await getRedis().set(key, JSON.stringify(record), { ex: ASK_KV_TTL_S });
    } else {
      const index = askConversationKey(conversationId);
      const tx = getRedis().multi();
      tx.set(key, JSON.stringify(record), { ex: ASK_KV_TTL_S });
      tx.sadd(index, key);
      tx.expire(index, ASK_KV_TTL_S);
      await tx.exec();
    }
    const marks =
      conversationId === undefined
        ? [interaction.requestId]
        : [interaction.requestId, conversationId];
    if (await wasForgotten(interaction.requestId, marks)) {
      const redis = getRedis();
      const written = [key, askTurnLinkKey(interaction.requestId)];
      await redis.del(...written);
      if (conversationId !== undefined) {
        await redis.srem(askConversationKey(conversationId), ...written);
      }
    }
  } catch (err) {
    if (isRedisNotConfigured(err)) return noteRedisSkipped();
    log.error('ask-log KV write failed', {
      requestId: interaction.requestId,
      error: describeError(err),
    });
  }
}
