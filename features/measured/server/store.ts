import type { Redis } from '@upstash/redis';
import { dayCountKey, LOAD_COUNT_FIELD } from '@/features/measured/wire/day-counts';
import type { VitalRecord } from '@/features/measured/wire/records';
import { HOURS_PER_DAY, isoWeek, SECONDS_PER_HOUR, utcDay } from '@/lib/time/time';

const VITALS_KEY_PREFIX = 'vitals';
const KEY_SEPARATOR = ':';
const TTL_DAYS = 21;
const COUNT_STEP = 1;

export const VITALS_TTL_S = TTL_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;
export const VITALS_WEEK_MAX_RECORDS = 6000;
export const VITALS_READ_PAGE = 1000;

export function weekCapWarning(count: number): string | undefined {
  return count >= VITALS_WEEK_MAX_RECORDS
    ? `warning: the week list is at its ${VITALS_WEEK_MAX_RECORDS} record cap, the oldest records are dropped`
    : undefined;
}

export function vitalsKey(week: string): string {
  return `${VITALS_KEY_PREFIX}${KEY_SEPARATOR}${week}`;
}

interface ListReader {
  lrange(key: string, start: number, stop: number): Promise<unknown[]>;
}

export async function readWeekRecords(redis: ListReader, week: string): Promise<unknown[]> {
  const pages: unknown[][] = [];
  let page: unknown[];
  do {
    const last = -1 - pages.length * VITALS_READ_PAGE;
    page = await redis.lrange(vitalsKey(week), last - VITALS_READ_PAGE + 1, last);
    pages.unshift(page);
  } while (page.length === VITALS_READ_PAGE);
  return pages.flat();
}

export async function storeVitals(
  redis: Pick<Redis, 'multi'>,
  records: readonly VitalRecord[],
  now: Date,
  firstOfView: boolean,
): Promise<void> {
  if (records.length === 0) return;
  const key = vitalsKey(isoWeek(now));
  const tx = redis
    .multi()
    .lpush(key, ...records.map((record) => JSON.stringify(record)))
    .ltrim(key, 0, VITALS_WEEK_MAX_RECORDS - 1)
    .expire(key, VITALS_TTL_S);
  if (firstOfView) {
    const dayKey = dayCountKey(utcDay(now));
    tx.hincrby(dayKey, LOAD_COUNT_FIELD.kept, COUNT_STEP).expire(dayKey, VITALS_TTL_S);
  }
  await tx.exec();
}

export async function countExcludedLoad(redis: Pick<Redis, 'multi'>, now: Date): Promise<void> {
  const dayKey = dayCountKey(utcDay(now));
  await redis
    .multi()
    .hincrby(dayKey, LOAD_COUNT_FIELD.excluded, COUNT_STEP)
    .expire(dayKey, VITALS_TTL_S)
    .exec();
}
