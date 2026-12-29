import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/city/[version]/route';
import { type CityFile, windowStart } from '@/features/home/github/model/city-record';
import { GithubSection } from '@/features/home/github/ui/GithubSection';
import * as redis from '@/lib/redis/redis';
import committed from '@/public/city.json';
import { cityEditions } from './city-source';

const next = vi.hoisted(() => ({ cacheLife: vi.fn() }));

vi.mock('next/cache', () => next);

const get = vi.fn();

const dayFrom = (day: string, days: number) => {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 'YYYY-MM-DD'.length);
};

const snapshot = (days: number, merged: number): CityFile => {
  const until = dayFrom(committed.until, days);
  return {
    since: windowStart(until),
    until,
    repos: ['portfolio'],
    checks: [merged],
    items: Array.from({ length: merged }, (_, index) => [
      index + 1,
      1,
      1,
      committed.until,
      0,
      'A',
      0,
      0,
      1,
    ]),
  };
};

const visit = async () => {
  const [edition] = await cityEditions();
  const view = render(<GithubSection locale="pt" edition={edition} />);
  const page = {
    version: edition.version,
    days: view.getByText(/^Integrados de/).textContent,
    total: view.getByText('pull requests').previousElementSibling?.textContent,
  };
  view.unmount();
  return page;
};

const data = (version: string) =>
  GET(new Request(`http://localhost/api/city/${version}`), {
    params: Promise.resolve({ version }),
  });

describe('a new day of the city', () => {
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

  it('keeps the version and the data address while the store holds the same snapshot', async () => {
    get.mockResolvedValue({ current: snapshot(1, 2), previous: null });
    const first = await visit();
    expect(await visit()).toEqual(first);
    const answer = await data(first.version);
    expect(answer.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(next.cacheLife).toHaveBeenCalledWith('hours');
  });

  it('shows the new version, days and numbers once the hourly answer is read again', async () => {
    get.mockResolvedValue({ current: snapshot(1, 2), previous: null });
    const before = await visit();
    get.mockResolvedValue({ current: snapshot(2, 3), previous: snapshot(1, 2) });
    const after = await visit();
    expect(after.version).not.toBe(before.version);
    expect(after.days).not.toBe(before.days);
    expect([before.total, after.total]).toEqual(['2', '3']);
    expect((await data(after.version)).status).toBe(200);
    expect((await data(before.version)).status).toBe(200);
  });
});
