import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CITY_SNAPSHOT_KEY, windowStart } from '@/features/home/github/model/city-record';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { reportStaleCity } from './city-freshness';
import { cityEditions, committedEdition, latestEditions } from './city-source';

const send = vi.hoisted(() => {
  process.env.RESEND_API_KEY = 'key-for-tests';
  return vi.fn(async () => ({ error: null }));
});

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));
vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const beforeMidnight = new Date('2099-12-28T02:59:59.999Z');
const midnight = new Date('2099-12-28T03:00:00.000Z');
const snapshot = (until: string) => ({
  since: windowStart(until),
  until,
  repos: [],
  checks: [],
  items: [],
});
const today = snapshot('2099-12-27');
const tomorrow = snapshot('2099-12-28');
const yesterday = snapshot('2099-12-26');
const timeLeftMs = 30_000;
const loaders = { cityEditions, latestEditions };
const days = async (load: typeof latestEditions) => (await load()).map(({ file }) => file.until);

describe('the last completed day in São Paulo', () => {
  beforeEach(async () => {
    vi.setSystemTime(beforeMidnight);
    send.mockClear();
    redis.recover();
    await redis.flushall();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(Object.entries(loaders))(
    '%s keeps only the completed previous edition and the committed file before midnight',
    async (_name, load) => {
      await redis.set(CITY_SNAPSHOT_KEY, { current: today, previous: yesterday });
      expect(await days(load)).toEqual([committedEdition.file.until, yesterday.until]);
    },
  );

  it.each(Object.entries(loaders))(
    '%s excludes tomorrow and admits the previous edition exactly at midnight',
    async (_name, load) => {
      await redis.set(CITY_SNAPSHOT_KEY, { current: tomorrow, previous: today });
      expect(await days(load)).toEqual([committedEdition.file.until]);
      vi.setSystemTime(midnight);
      expect(await days(load)).toEqual([committedEdition.file.until, today.until]);
    },
  );

  it('alerts on the unfinished day and accepts it as fresh at midnight', async () => {
    await redis.set(CITY_SNAPSHOT_KEY, { current: today, previous: yesterday });
    expect(await reportStaleCity('id', timeLeftMs)).toBe('mailed');
    vi.setSystemTime(midnight);
    expect(await reportStaleCity('id', timeLeftMs)).toBe('fresh');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
