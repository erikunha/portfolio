import 'server-only';

import { incrementDailyCounter } from '@/features/ask/server/daily-counter';
import type { GuardFinding } from '@/features/ask/server/output-guard';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { isRedisNotConfigured } from '@/lib/redis/redis';
import { noteRedisSkipped } from '@/lib/redis/redis-skip-notice';

const GUARD_COUNTER_PREFIX = 'ask:guard';

export async function countAskGuardFinding(
  kind: GuardFinding['kind'],
  now = new Date(),
): Promise<void> {
  try {
    await incrementDailyCounter(GUARD_COUNTER_PREFIX, kind, now);
  } catch (err) {
    if (isRedisNotConfigured(err)) return noteRedisSkipped();
    log.error('ask guard counter write failed', { kind, error: describeError(err) });
  }
}
