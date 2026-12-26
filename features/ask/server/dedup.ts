import { log } from '@/lib/log/log';
import { getRedis, isRedisNotConfigured } from '@/lib/redis/redis';
import { noteRedisSkipped } from '@/lib/redis/redis-skip-notice';

const QUESTION_HASH_LENGTH = 16;
const DEDUP_LOCK_TTL_S = 60;
const DEDUP_LOCK_ACQUIRED = 'OK';
const RELEASE_OWN_LOCK_SCRIPT = `-- identical-question lock: release only the holder's
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`;

export type QuestionLockCheck = { allowed: boolean; held: boolean };

async function identicalQuestionKey(ipHash: string, question: string): Promise<string> {
  const qBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(question));
  const qHash = Buffer.from(qBytes).toString('hex').slice(0, QUESTION_HASH_LENGTH);
  return `ask:dedup:${ipHash}:${qHash}`;
}

export async function releaseIdenticalQuestion(
  ipHash: string | null,
  question: string,
  holder?: string,
): Promise<void> {
  if (ipHash === null) return;
  try {
    const key = await identicalQuestionKey(ipHash, question);
    if (holder === undefined) await getRedis().del(key);
    else await getRedis().eval(RELEASE_OWN_LOCK_SCRIPT, [key], [holder]);
  } catch (err) {
    if (isRedisNotConfigured(err)) return noteRedisSkipped();
    log.error('identical-question release failed, the lock expires on its own', { err });
  }
}

export async function checkIdenticalQuestion(
  ipHash: string | null,
  question: string,
  holder: string,
): Promise<QuestionLockCheck> {
  if (ipHash === null) return { allowed: true, held: false };
  try {
    const key = await identicalQuestionKey(ipHash, question);
    const result = await getRedis().set(key, holder, { nx: true, ex: DEDUP_LOCK_TTL_S });
    const held = result === DEDUP_LOCK_ACQUIRED;
    return { allowed: held, held };
  } catch (err) {
    if (isRedisNotConfigured(err)) noteRedisSkipped();
    else log.error('identical-question check failed, allowing', { err });
    return { allowed: true, held: false };
  }
}
