import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CityFile, windowStart } from '@/features/home/github/model/city-record';
import * as redis from '@/lib/redis/redis';
import committed from '@/public/city.json';
import { cityEditions } from './city-source';

const next = vi.hoisted(() => ({ cacheLife: vi.fn() }));

vi.mock('next/cache', () => next);

const get = vi.fn();

const fallback = committed as unknown as CityFile;
const dayFrom = (day: string, days: number) => {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 'YYYY-MM-DD'.length);
};
const file = (days: number): CityFile => ({
  since: windowStart(dayFrom(fallback.until, days)),
  until: dayFrom(fallback.until, days),
  repos: ['portfolio'],
  checks: [1],
  items: [[1, 1, 1, dayFrom(fallback.until, days), 0, 'A', 0, 0, 1]],
});

const editions = async () => (await cityEditions()).map(({ file }) => file.until);

describe('cityEditions', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(dayFrom(committed.until, 4)));
    next.cacheLife.mockReset();
    get.mockReset();
    vi.spyOn(redis, 'getRedis').mockReturnValue({ get } as unknown as ReturnType<
      typeof redis.getRedis
    >);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('prefers the complete edition when only the merged additions are missing', async () => {
    const { additions, ...current } = fallback;
    expect(additions).toBeDefined();
    get.mockResolvedValue({ current, previous: file(-1) });
    const [first, second, third] = await cityEditions();
    expect(first.file).toEqual(fallback);
    expect(second?.file).toEqual(current);
    expect(second?.version).not.toBe(first.version);
    expect(third?.file).toEqual(file(-1));
  });

  it('keeps a different publication from the same day even without a split', async () => {
    const current = file(0);
    get.mockResolvedValue({ current });
    const [first] = await cityEditions();
    expect(first.file).toEqual(current);
  });

  it('puts the published snapshot first and keeps the day before and the committed file', async () => {
    get.mockResolvedValue({ current: file(2), previous: file(1) });
    expect(await editions()).toEqual([file(2).until, file(1).until, fallback.until]);
    expect(get).toHaveBeenCalledWith('city:snapshot');
    expect(next.cacheLife).toHaveBeenCalledWith('hours');
  });

  it.each([
    ['holds nothing', () => Promise.resolve(null)],
    ['cannot be reached', () => Promise.reject(new Error('down'))],
    ['holds an invalid snapshot', () => Promise.resolve({ current: { until: 'soon' } })],
  ])('uses the committed file when the store %s, and asks again soon', async (_name, answer) => {
    get.mockImplementation(answer);
    expect(await editions()).toEqual([fallback.until]);
    expect(next.cacheLife).toHaveBeenCalledWith('minutes');
  });

  it('never serves a published snapshot that does not cover a year', async () => {
    const { since: _, ...undated } = file(3);
    const halfYear = { ...file(2), since: dayFrom(file(2).until, -183) };
    get.mockResolvedValue({ current: undated, previous: halfYear });
    expect(await editions()).toEqual([fallback.until]);
  });

  it('uses the committed file when the published snapshot is older than it', async () => {
    get.mockResolvedValue({ current: file(-1), previous: null });
    expect(await editions()).toEqual([fallback.until, file(-1).until]);
  });

  it('gives two snapshots of one day two versions, each naming its day', async () => {
    get.mockResolvedValue({ current: file(1), previous: { ...file(1), repos: ['ledgerlens'] } });
    const [first, second] = await cityEditions();
    expect(first?.version).toMatch(new RegExp(`^${file(1).until}-[0-9a-f]{8}$`));
    expect(second?.version).not.toBe(first?.version);
  });
});
