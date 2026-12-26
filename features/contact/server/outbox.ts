import 'server-only';

import { getRedis } from '@/lib/redis/redis';
import { HOURS_PER_DAY, MS_PER_HOUR, SECONDS_PER_HOUR } from '@/lib/time/time';

const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const GAVE_UP_KEY = 'contact:outbox:gave-up';
const FIRST_INDEX = 0;
const LAST_INDEX = -1;
const INITIAL_ATTEMPTS = 0;
const ATTEMPT_INCREMENT = 1;

const ADMISSION_REPLY = { full: 0, admitted: 1, alreadyPending: 2, messageMissing: 3 } as const;
const RELEASE_REPLY = { kept: 0, released: 1 } as const;
const DISCARD_REPLY = { pending: 0, discarded: 1 } as const;
const ADMISSION_INPUT_ERROR = 'contact outbox admission needs an id and a readable receivedAt';
const ADMISSION_REPLY_ERROR = 'contact outbox admission returned an unknown reply';
const ADMISSION_MISSING_ERROR = 'contact outbox admission refused: the message is not stored';
const DISCARD_REPLY_ERROR = 'contact message discard returned an unknown reply';

const ADMISSION_SCRIPT = `
local score = tonumber(ARGV[2])
local cap = tonumber(ARGV[3])
if not score or not cap then
  return redis.error_reply('contact outbox admission: score and cap must be numbers')
end
if redis.call('EXISTS', KEYS[3]) == 0 then
  return ${ADMISSION_REPLY.messageMissing}
end
if redis.call('ZSCORE', KEYS[1], ARGV[1]) then
  return ${ADMISSION_REPLY.alreadyPending}
end
if redis.call('ZCARD', KEYS[1]) >= cap then
  return ${ADMISSION_REPLY.full}
end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[4])
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[1])
return ${ADMISSION_REPLY.admitted}
`;

const RELEASE_SCRIPT = `
local current = tonumber(redis.call('HGET', KEYS[1], ARGV[1]))
if current == nil or current ~= tonumber(ARGV[2]) then
  return ${RELEASE_REPLY.kept}
end
redis.call('HINCRBY', KEYS[1], ARGV[1], -tonumber(ARGV[3]))
return ${RELEASE_REPLY.released}
`;

const DISCARD_SCRIPT = `
if redis.call('ZSCORE', KEYS[1], ARGV[1]) then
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
export const CONTACT_GAVE_UP = 'gave-up';

export function isContactRetryExpired(receivedAtMs: number, nowMs: number): boolean {
  const age = nowMs - receivedAtMs;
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
  const key = contactMessageKey(msgId);
  const value = JSON.stringify(payload);
  const ex = CONTACT_MESSAGE_TTL_SECONDS;
  if ((await getRedis().set(key, value, { ex, nx: true })) !== null) return;
  const stored = await getContactMessage(msgId);
  const now = Date.parse(payload.receivedAt);
  if (stored && !isContactRetryExpired(Date.parse(stored.receivedAt), now)) return;
  await getRedis().set(key, value, { ex });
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

export async function enqueueContact(msgId: string, receivedAt: string): Promise<boolean> {
  const score = Date.parse(receivedAt);
  if (!msgId || !Number.isFinite(score)) throw new RangeError(ADMISSION_INPUT_ERROR);
  const reply = await getRedis().eval<string[], unknown>(
    ADMISSION_SCRIPT,
    [OUTBOX_KEY, ATTEMPTS_KEY, contactMessageKey(msgId)],
    [msgId, String(score), String(CONTACT_OUTBOX_MAX), String(INITIAL_ATTEMPTS)],
  );
  if (reply === ADMISSION_REPLY.admitted || reply === ADMISSION_REPLY.alreadyPending) return true;
  if (reply === ADMISSION_REPLY.full) return false;
  if (reply === ADMISSION_REPLY.messageMissing) throw new Error(ADMISSION_MISSING_ERROR);
  throw new Error(ADMISSION_REPLY_ERROR);
}

export async function isContactPending(msgId: string): Promise<boolean> {
  return (await getRedis().zscore(OUTBOX_KEY, msgId)) !== null;
}

export function getPendingContactIds(): Promise<string[]> {
  return getRedis().zrange<string[]>(OUTBOX_KEY, FIRST_INDEX, LAST_INDEX);
}

export function getContactMessage(msgId: string): Promise<ContactMessage | null> {
  return getRedis().get<ContactMessage>(contactMessageKey(msgId));
}

export async function getContactAttempts(msgId: string): Promise<number> {
  return (await getRedis().hget<number>(ATTEMPTS_KEY, msgId)) ?? INITIAL_ATTEMPTS;
}

export function incrementContactAttempts(msgId: string): Promise<number> {
  return getRedis().hincrby(ATTEMPTS_KEY, msgId, ATTEMPT_INCREMENT);
}

export async function releaseContactAttempt(msgId: string, reserved: number): Promise<boolean> {
  const reply = await getRedis().eval<string[], unknown>(
    RELEASE_SCRIPT,
    [ATTEMPTS_KEY],
    [msgId, String(reserved), String(ATTEMPT_INCREMENT)],
  );
  return reply === RELEASE_REPLY.released;
}

export async function removePendingContact(
  msgId: string,
  outcome?: typeof CONTACT_GAVE_UP,
): Promise<void> {
  const transaction = getRedis().multi();
  transaction.zrem(OUTBOX_KEY, msgId);
  transaction.hdel(ATTEMPTS_KEY, msgId);
  if (outcome === CONTACT_GAVE_UP) {
    const now = Date.now();
    transaction.zremrangebyscore(GAVE_UP_KEY, FIRST_INDEX, now - MESSAGE_RETENTION_MS);
    transaction.zadd(GAVE_UP_KEY, { score: now, member: msgId });
    transaction.expire(GAVE_UP_KEY, CONTACT_MESSAGE_TTL_SECONDS);
  } else {
    transaction.zrem(GAVE_UP_KEY, msgId);
  }
  await transaction.exec();
}

export async function countContactGiveUps(): Promise<number> {
  const gaveUp = await getRedis().zrange<string[]>(GAVE_UP_KEY, FIRST_INDEX, LAST_INDEX);
  return gaveUp.length;
}
