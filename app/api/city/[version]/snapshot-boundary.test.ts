import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cityTotals, parseCitySnapshot } from '@/features/home/github/model/city-snapshot';
import { cityEditions } from '@/features/home/github/server/city-source';
import * as redis from '@/lib/redis/redis';
import committed from '@/public/city.json';
import { GET } from './route';

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

const since = '2098-12-28';
const until = '2099-12-27';
const file = (day: string, open = 0, category: unknown = 0) => ({
  since,
  until,
  repos: ['example'],
  checks: [2],
  items: [[1, 3, 2, day, category, 'Title', open, 0, 1]],
});

describe('the public city snapshot', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2100-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['current', 'previous'])('refuses unlisted fields in the %s edition', async (slot) => {
    const stored = { [slot]: { ...file(until), internalNote: 'private' } };
    vi.spyOn(redis, 'getRedis').mockReturnValue({
      get: async () => stored,
    } as unknown as ReturnType<typeof redis.getRedis>);
    const editions = await cityEditions();
    for (const { version } of editions) {
      const response = await GET(new Request(`http://localhost/api/city/${version}`), {
        params: Promise.resolve({ version }),
      });
      expect(await response.json()).toEqual(committed);
    }
    expect(editions).toHaveLength(1);
  });

  it.each([
    ['2098-12-27', 0],
    ['2099-12-28', 0],
    ['2099-12-28', 1],
  ] as const)('rejects %s outside the snapshot for open flag %d', (day, open) => {
    expect(() => parseCitySnapshot(file(day, open))).toThrow('items[0] day');
  });

  it.each([since, until])('includes a merge on %s in both totals', (day) => {
    const totals = cityTotals(parseCitySnapshot(file(day)));
    expect(totals.merged).toBe(1);
    expect(totals.perMonth.reduce((sum, month) => sum + month.merged, 0)).toBe(1);
  });

  it('keeps an older pull request that is still open', () => {
    expect(cityTotals(parseCitySnapshot(file('2097-01-01', 1))).open).toBe(1);
  });

  it.each(['0', 'length', [0]])('requires a numeric category index for %j', (value) => {
    expect(() => parseCitySnapshot(file(until, 0, value))).toThrow('items[0] category');
  });
});
