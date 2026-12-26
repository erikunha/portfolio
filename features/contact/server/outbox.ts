import 'server-only';

import { getRedis } from '@/lib/redis/redis';
import { HOURS_PER_DAY, MS_PER_HOUR, SECONDS_PER_HOUR } from '@/lib/time/time';

const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const GAVE_UP_KEY = 'contact:outbox:gave-up';
const FIRST_INDEX = 0;
const LAST_INDEX = -1;
const NO_FAILURES = 0;
const FAILURE_INCREMENT = 1;
const CAP_FOR_REQUEUE = 0;
const OLDEST_SCORE = 0;

const ADMISSION_REPLY = { full: 0, admitted: 1, alreadyPending: 2, messageMissing: 3 } as const;
const ENTRY_REPLY = { changed: 0, applied: 1 } as const;
const DISCARD_REPLY = { pending: 0, discarded: 1 } as const;
const ADMISSION_INPUT_ERROR = 'contact outbox admission needs an id and a readable receivedAt';
const ADMISSION_REPLY_ERROR = 'contact outbox admission returned an unknown reply';
const ADMISSION_MISSING_ERROR = 'contact outbox admission refused: the message is not stored';
const DISCARD_REPLY_ERROR = 'contact message discard returned an unknown reply';
const ENTRY_REPLY_ERROR = 'contact outbox entry change returned an unknown reply';

const ADMISSION_SCRIPT = `
local queuedAt = tonumber(ARGV[2])
local cap = tonumber(ARGV[3])
if not queuedAt or not cap then
  return redis.error_reply('contact outbox admission: score and cap must be numbers')
end
if redis.call('EXISTS', KEYS[3]) == 0 then
  return ${ADMISSION_REPLY.messageMissing}
end
local previous = redis.call('ZSCORE', KEYS[1], ARGV[1])
if previous then
  redis.call('HSET', KEYS[2], ARGV[1], ARGV[4])
  redis.call('ZADD', KEYS[1], math.max(queuedAt, tonumber(previous) + 1), ARGV[1])
  return ${ADMISSION_REPLY.alreadyPending}
end
if redis.call('ZCARD', KEYS[1]) >= cap then
  return ${ADMISSION_REPLY.full}
end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[4])
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[1])
return ${ADMISSION_REPLY.admitted}
`;

const FAILURE_SCRIPT = `
local queuedAt = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not queuedAt or tonumber(queuedAt) ~= tonumber(ARGV[2]) then
  return ${ENTRY_REPLY.changed}
end
redis.call('HINCRBY', KEYS[2], ARGV[1], ARGV[3])
return ${ENTRY_REPLY.applied}
`;

const GIVE_UP_SCRIPT = `
local queuedAt = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not queuedAt or tonumber(queuedAt) ~= tonumber(ARGV[2]) then
  return ${ENTRY_REPLY.changed}
end
redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('HDEL', KEYS[2], ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[3], 0, ARGV[4])
redis.call('ZADD', KEYS[3], ARGV[3], ARGV[1])
redis.call('EXPIRE', KEYS[3], ARGV[5])
return ${ENTRY_REPLY.applied}
`;

const ORPHAN_SCRIPT = `
local queuedAt = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not queuedAt or tonumber(queuedAt) ~= tonumber(ARGV[2]) then
  return ${ENTRY_REPLY.changed}
end
if redis.call('EXISTS', KEYS[4]) == 1 then
  return ${ENTRY_REPLY.changed}
end
redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('HDEL', KEYS[2], ARGV[1])
redis.call('ZREM', KEYS[3], ARGV[1])
return ${ENTRY_REPLY.applied}
`;

const DISCARD_SCRIPT = `
if redis.call('ZSCORE', KEYS[1], ARGV[1]) and redis.call('EXISTS', KEYS[2]) == 1 then
  return ${DISCARD_REPLY.pending}
end
if not redis.call('ZSCORE', KEYS[3], ARGV[1]) then
  redis.call('DEL', KEYS[2])
end
return ${DISCARD_REPLY.discarded}
`;

const MESSAGE_RETENTION_DAYS = 90;
export const CONTACT_MESSAGE_TTL_SECONDS =
  SECONDS_PER_HOUR * HOURS_PER_DAY * MESSAGE_RETENTION_DAYS;
const MESSAGE_RETENTION_MS = MS_PER_HOUR * HOURS_PER_DAY * MESSAGE_RETENTION_DAYS;
export const CONTACT_MAX_RETRY_ATTEMPTS = 3;
const RESEND_IDEMPOTENCY_WINDOW_MS = HOURS_PER_DAY * MS_PER_HOUR;
export const CONTACT_MAX_RETRY_AGE_MS = RESEND_IDEMPOTENCY_WINDOW_MS;
export const CONTACT_OUTBOX_MAX = 200;

export function isContactRetryExpired(queuedAtMs: number, nowMs: number): boolean {
  const age = nowMs - queuedAtMs;
  return !Number.isFinite(age) || age >= CONTACT_MAX_RETRY_AGE_MS;
}

export interface ContactMessage {
  name: string;
  email: string;
  message: string;
  receivedAt: string;
}

export const contactMessageKey = (msgId: string) => `contact:msg:${msgId}`;

export async function saveContactMessage(msgId: string, payload: ContactMessage): Promise<void> {
  await getRedis().set(contactMessageKey(msgId), JSON.stringify(payload), {
    ex: CONTACT_MESSAGE_TTL_SECONDS,
  });
}

export const CONTACT_DISCARD = { pending: 'pending', discarded: 'discarded' } as const;
export type ContactDiscard = (typeof CONTACT_DISCARD)[keyof typeof CONTACT_DISCARD];

export async function discardContactMessageUnlessPending(msgId: string): Promise<ContactDiscard> {
  const reply = await getRedis().eval<string[], unknown>(
    DISCARD_SCRIPT,
    [OUTBOX_KEY, contactMessageKey(msgId), GAVE_UP_KEY],
    [msgId],
  );
  if (reply === DISCARD_REPLY.pending) return CONTACT_DISCARD.pending;
  if (reply === DISCARD_REPLY.discarded) return CONTACT_DISCARD.discarded;
  throw new Error(DISCARD_REPLY_ERROR);
}

async function admit(msgId: string, queuedAt: string, cap: number): Promise<unknown> {
  const score = Date.parse(queuedAt);
  if (!msgId || !Number.isFinite(score)) throw new RangeError(ADMISSION_INPUT_ERROR);
  return getRedis().eval<string[], unknown>(
    ADMISSION_SCRIPT,
    [OUTBOX_KEY, ATTEMPTS_KEY, contactMessageKey(msgId)],
    [msgId, String(score), String(cap), String(NO_FAILURES)],
  );
}

export async function enqueueContact(msgId: string, queuedAt: string): Promise<boolean> {
  const reply = await admit(msgId, queuedAt, CONTACT_OUTBOX_MAX);
  if (reply === ADMISSION_REPLY.admitted || reply === ADMISSION_REPLY.alreadyPending) return true;
  if (reply === ADMISSION_REPLY.full) return false;
  if (reply === ADMISSION_REPLY.messageMissing) throw new Error(ADMISSION_MISSING_ERROR);
  throw new Error(ADMISSION_REPLY_ERROR);
}

export async function requeuePendingContact(msgId: string, queuedAt: string): Promise<boolean> {
  const reply = await admit(msgId, queuedAt, CAP_FOR_REQUEUE);
  if (reply === ADMISSION_REPLY.alreadyPending) return true;
  if (reply === ADMISSION_REPLY.full || reply === ADMISSION_REPLY.messageMissing) return false;
  throw new Error(ADMISSION_REPLY_ERROR);
}

export function getPendingContactIds(): Promise<string[]> {
  return getRedis().zrange<string[]>(OUTBOX_KEY, FIRST_INDEX, LAST_INDEX);
}

export function getContactQueuedAt(msgId: string): Promise<number | null> {
  return getRedis().zscore(OUTBOX_KEY, msgId);
}

export function getContactMessage(msgId: string): Promise<ContactMessage | null> {
  return getRedis().get<ContactMessage>(contactMessageKey(msgId));
}

export async function getContactFailures(msgId: string): Promise<number> {
  return (await getRedis().hget<number>(ATTEMPTS_KEY, msgId)) ?? NO_FAILURES;
}

async function changeEntry(script: string, keys: string[], args: string[]): Promise<boolean> {
  const reply = await getRedis().eval<string[], unknown>(script, keys, args);
  if (reply === ENTRY_REPLY.applied) return true;
  if (reply === ENTRY_REPLY.changed) return false;
  throw new Error(ENTRY_REPLY_ERROR);
}

export function recordContactFailure(msgId: string, queuedAt: number): Promise<boolean> {
  return changeEntry(
    FAILURE_SCRIPT,
    [OUTBOX_KEY, ATTEMPTS_KEY],
    [msgId, String(queuedAt), String(FAILURE_INCREMENT)],
  );
}

export function giveUpContact(msgId: string, queuedAt: number): Promise<boolean> {
  const now = Date.now();
  return changeEntry(
    GIVE_UP_SCRIPT,
    [OUTBOX_KEY, ATTEMPTS_KEY, GAVE_UP_KEY],
    [
      msgId,
      String(queuedAt),
      String(now),
      String(now - MESSAGE_RETENTION_MS),
      String(CONTACT_MESSAGE_TTL_SECONDS),
    ],
  );
}

export function dropOrphanContact(msgId: string, queuedAt: number): Promise<boolean> {
  return changeEntry(
    ORPHAN_SCRIPT,
    [OUTBOX_KEY, ATTEMPTS_KEY, GAVE_UP_KEY, contactMessageKey(msgId)],
    [msgId, String(queuedAt)],
  );
}

export async function removePendingContact(msgId: string): Promise<void> {
  const transaction = getRedis().multi();
  transaction.zrem(OUTBOX_KEY, msgId);
  transaction.hdel(ATTEMPTS_KEY, msgId);
  transaction.zrem(GAVE_UP_KEY, msgId);
  await transaction.exec();
}

export async function countContactGiveUps(): Promise<number> {
  const redis = getRedis();
  await redis.zremrangebyscore(GAVE_UP_KEY, OLDEST_SCORE, Date.now() - MESSAGE_RETENTION_MS);
  const gaveUp = await redis.zrange<string[]>(GAVE_UP_KEY, FIRST_INDEX, LAST_INDEX);
  return gaveUp.length;
}
