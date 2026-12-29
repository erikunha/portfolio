import 'server-only';

import { ASK_HISTORY_MAX_TURNS, type ConversationTurn } from '@/features/ask/server/conversation';
import { MAX_ANSWER_CHARS, validateAnswer } from '@/features/ask/server/output-guard';
import { redactPii } from '@/features/ask/server/redact-pii';
import { parseStoredConversationId } from '@/features/ask/wire/conversation-id';
import type { AskFailureReason } from '@/features/ask/wire/failure-reason';
import { ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';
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
const REDACTION_MARK = /^\[[a-z-]+\]/;
export const ASK_KV_TTL_S = ASK_KV_TTL_DAYS * SECONDS_PER_DAY;

export function askLogKey(date: string, requestId: string): string {
  return `ask:log:${date}:${requestId}`;
}

const CONVERSATION_MEMBER_PATTERN = /^ask:(?:log:\d{4}-\d{2}-\d{2}|conv-of|turns):[0-9a-f-]{36}$/;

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

function askTurnsKey(conversationId: string): string {
  return `ask:turns:${conversationId}`;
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
    const conversationId = parseStoredConversationId(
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
  askedAt?: number;
};

type TurnOutcomeFields = Pick<AskInteraction, 'status' | 'answer' | 'guard'>;

export function isUsableTurn({ status, answer, guard }: TurnOutcomeFields): boolean {
  return status === 'completed' && guard?.clean === true && answer.length > 0;
}

function storedTurn(value: unknown): ConversationTurn | null {
  const record = decodeStored(value);
  if (typeof record !== 'object' || record === null) return null;
  const stored = record as AskInteraction;
  const { question, answer } = stored;
  if (typeof question !== 'string' || typeof answer !== 'string') return null;
  if (!isUsableTurn(stored) || !validateAnswer(answer, stored.status).clean) return null;
  return { question, answer };
}

export async function readStoredTurns(conversationId: string): Promise<ConversationTurn[]> {
  const redis = getRedis();
  const keys = await redis.zrange<string[]>(
    askTurnsKey(conversationId),
    -ASK_HISTORY_MAX_TURNS,
    -1,
  );
  if (keys.length === 0) return [];
  const [forgotten, ...records] = await redis.mget<unknown[]>(
    askForgottenKey(conversationId),
    ...keys,
  );
  if (forgotten !== null && forgotten !== undefined) return [];
  return records.map(storedTurn).filter((turn) => turn !== null);
}

function cleanedVisitorText(text: string): string {
  return redactPii(withoutCredentials(text));
}

function sharedStart(first: string, second: string): string {
  let at = 0;
  while (at < first.length && first[at] === second[at]) at += 1;
  return first.slice(0, at);
}

function cleanedModelQuestion(question: string): string {
  if (question.length <= ASK_MAX_QUESTION_CHARS) {
    return cleanedVisitorText(question).slice(0, ASK_MAX_QUESTION_CHARS);
  }
  const seen = cleanedVisitorText(question.slice(0, ASK_MAX_QUESTION_CHARS));
  const whole = cleanedVisitorText(question);
  const shared = sharedStart(seen, whole);
  const splitByTheCut = shared.length < seen.length;
  const mark = splitByTheCut ? (REDACTION_MARK.exec(whole.slice(shared.length))?.[0] ?? '') : '';
  return `${shared}${mark}`.slice(0, ASK_MAX_QUESTION_CHARS);
}

async function removeIfForgotten(key: string, interaction: AskInteraction): Promise<void> {
  const { requestId, conversationId } = interaction;
  const marks = conversationId === undefined ? [requestId] : [requestId, conversationId];
  if (!(await wasForgotten(requestId, marks))) return;
  const redis = getRedis();
  const written = [key, askTurnLinkKey(requestId)];
  await redis.del(...written);
  if (conversationId === undefined) return;
  const turnList = askTurnsKey(conversationId);
  await redis.zrem(turnList, key);
  const emptied = (await redis.zrange(turnList, 0, 0)).length === 0;
  const gone = emptied ? [...written, turnList] : written;
  await redis.srem(askConversationKey(conversationId), ...gone);
}

export async function persistAskInteraction(interaction: AskInteraction): Promise<void> {
  const today = interaction.ts.slice(0, ISO_DATE_LENGTH);
  const key = askLogKey(today, interaction.requestId);
  const { askedAt, ...stored } = interaction;
  const record = {
    ...stored,
    question: cleanedModelQuestion(interaction.question),
    answer: cleanedVisitorText(interaction.answer).slice(0, MAX_ANSWER_CHARS),
  };
  const { conversationId } = interaction;
  const turns = conversationId === undefined ? null : askTurnsKey(conversationId);
  try {
    if (conversationId === undefined) {
      await getRedis().set(key, JSON.stringify(record), { ex: ASK_KV_TTL_S });
    } else {
      const index = askConversationKey(conversationId);
      const tx = getRedis().multi();
      tx.set(key, JSON.stringify(record), { ex: ASK_KV_TTL_S });
      tx.sadd(index, key);
      tx.expire(index, ASK_KV_TTL_S);
      if (turns !== null && isUsableTurn(record)) {
        tx.zadd(turns, { score: askedAt ?? Date.parse(interaction.ts), member: key });
        tx.expire(turns, ASK_KV_TTL_S);
        tx.sadd(index, turns);
      }
      await tx.exec();
    }
    await removeIfForgotten(key, interaction);
  } catch (err) {
    if (isRedisNotConfigured(err)) return noteRedisSkipped();
    log.error('ask-log KV write failed', {
      requestId: interaction.requestId,
      error: describeError(err),
    });
  }
}
