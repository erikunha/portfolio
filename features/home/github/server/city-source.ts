import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { cacheLife } from 'next/cache';
import { CITY_SNAPSHOT_KEY, type CityFile } from '@/features/home/github/model/city-record';
import { parseCitySnapshot } from '@/features/home/github/model/city-snapshot';
import { withTimeout } from '@/lib/http/with-timeout';
import { getRedis } from '@/lib/redis/redis';
import { utcDay } from '@/lib/time/time';
import { ERIK_TIME_ZONE, wallTime } from '@/lib/timezone/zones';
import committed from '@/public/city.json';

export type CityEdition = { version: string; file: CityFile };

const DIGEST_LENGTH = 8;

const editionOf = (file: CityFile): CityEdition => ({
  version: `${file.until}-${createHash('sha256').update(JSON.stringify(file)).digest('hex').slice(0, DIGEST_LENGTH)}`,
  file,
});

export const committedEdition = editionOf(committed as unknown as CityFile);

export function publishedDay(file: unknown, now: number): string | null {
  try {
    const { until } = parseCitySnapshot(file);
    return until < utcDay(wallTime(ERIK_TIME_ZONE, new Date(now))) ? until : null;
  } catch {
    return null;
  }
}

function readable(file: unknown, now: number): CityEdition[] {
  return publishedDay(file, now) ? [editionOf(file as CityFile)] : [];
}

function editionsOf(stored: unknown): [CityEdition, ...CityEdition[]] {
  const { current, previous } = (stored ?? {}) as { current?: unknown; previous?: unknown };
  const now = Date.now();
  const [published] = readable(current, now);
  const kept = readable(previous, now);
  if (published && published.file.until >= committedEdition.file.until) {
    const { additions, ...withoutSplit } = committedEdition.file;
    if (
      additions !== undefined &&
      published.file.additions === undefined &&
      isDeepStrictEqual(published.file, withoutSplit)
    ) {
      return [committedEdition, published, ...kept];
    }
    return [published, ...kept, committedEdition];
  }
  return [committedEdition, ...(published ? [published] : []), ...kept];
}

async function storedSnapshot(): Promise<unknown> {
  try {
    return await withTimeout(() => getRedis().get(CITY_SNAPSHOT_KEY));
  } catch {
    return null;
  }
}

const LATEST_SECONDS = 60;

export async function latestEditions(): Promise<CityEdition[]> {
  'use cache';
  cacheLife({ stale: LATEST_SECONDS, revalidate: LATEST_SECONDS, expire: LATEST_SECONDS });
  return editionsOf(await storedSnapshot());
}

export async function cityEditions(): Promise<[CityEdition, ...CityEdition[]]> {
  'use cache';
  const editions = editionsOf(await storedSnapshot());
  cacheLife(editions[0] === committedEdition ? 'minutes' : 'hours');
  return editions;
}
