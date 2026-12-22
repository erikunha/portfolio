import 'server-only';

import { incrementDailyCounter } from '@/features/ask/server/daily-counter';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { isRedisNotConfigured } from '@/lib/redis/redis';
import { noteRedisSkipped } from '@/lib/redis/redis-skip-notice';

const REFUSAL_COUNTER_PREFIX = 'ask:refused';

export type AskRefusalStatus =
  | 'rate-limited'
  | 'dedup-rejected'
  | 'budget-exhausted'
  | 'budget-store-unavailable';

export async function countAskRefusal(status: AskRefusalStatus, now = new Date()): Promise<void> {
  try {
    await incrementDailyCounter(REFUSAL_COUNTER_PREFIX, status, now);
  } catch (err) {
    if (isRedisNotConfigured(err)) return noteRedisSkipped();
    log.error('ask refusal counter write failed', { status, error: describeError(err) });
  }
}
