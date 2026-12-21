import { HOURS_PER_DAY, MS_PER_HOUR, utcDay } from '@/lib/time/time';

const DAY_KEY_PREFIX = 'vitals:day:';
const WEEK_PATTERN = /^(\d{4})-W(\d{2})$/;
const DAYS_PER_WEEK = 7;
const JANUARY = 0;
const ISO_WEEK_ONE_DAY_OF_JANUARY = 4;
const MS_PER_DAY = MS_PER_HOUR * HOURS_PER_DAY;
const COUNT_HEADER = 'loads per day (kept, excluded as automated)';
const COLUMN_GAP = '  ';

export const LOAD_COUNT_FIELD = { kept: 'kept', excluded: 'excluded' } as const;
export type LoadCountField = (typeof LOAD_COUNT_FIELD)[keyof typeof LOAD_COUNT_FIELD];

export interface DayCount {
  day: string;
  kept: number;
  excluded: number;
}

export function dayCountKey(day: string): string {
  return `${DAY_KEY_PREFIX}${day}`;
}

export function weekDays(week: string): string[] {
  const match = WEEK_PATTERN.exec(week);
  if (!match) throw new Error(`not an ISO week: ${week}`);
  const year = Number(match[1]);
  const weekNumber = Number(match[2]);
  const januaryFourth = new Date(Date.UTC(year, JANUARY, ISO_WEEK_ONE_DAY_OF_JANUARY));
  const mondayOffset = (januaryFourth.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  const weekOneMonday = januaryFourth.getTime() - mondayOffset * MS_PER_DAY;
  const monday = weekOneMonday + (weekNumber - 1) * DAYS_PER_WEEK * MS_PER_DAY;
  return Array.from({ length: DAYS_PER_WEEK }, (_, index) =>
    utcDay(new Date(monday + index * MS_PER_DAY)),
  );
}

function countOf(stored: Record<string, unknown> | null, field: LoadCountField): number {
  const value = Number(stored?.[field] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export async function readDayCounts(
  redis: { hgetall: (key: string) => Promise<Record<string, unknown> | null> },
  week: string,
): Promise<DayCount[]> {
  return Promise.all(
    weekDays(week).map(async (day) => {
      const stored = await redis.hgetall(dayCountKey(day));
      return {
        day,
        kept: countOf(stored, LOAD_COUNT_FIELD.kept),
        excluded: countOf(stored, LOAD_COUNT_FIELD.excluded),
      };
    }),
  );
}

export function formatDayCounts(counts: readonly DayCount[]): string {
  return [
    COUNT_HEADER,
    ...counts.map(
      ({ day, kept, excluded }) =>
        `${day}${COLUMN_GAP}${LOAD_COUNT_FIELD.kept} ${kept}${COLUMN_GAP}${LOAD_COUNT_FIELD.excluded} ${excluded}`,
    ),
  ].join('\n');
}
