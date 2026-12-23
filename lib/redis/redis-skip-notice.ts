import { log } from '@/lib/log/log';

let noticed = false;

export function noteRedisSkipped(): void {
  if (noticed) return;
  noticed = true;
  log.warn(
    'Redis is not configured: rate limit, identical-question dedup, interaction log and counters are skipped',
  );
}
