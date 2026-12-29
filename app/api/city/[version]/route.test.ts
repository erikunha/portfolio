import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as redis from '@/lib/redis/redis';
import committed from '@/public/city.json';
import { GET } from './route';

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

const published = { since: '2098-12-28', until: '2099-12-27', repos: [], checks: [], items: [] };
const digest = async (file: unknown) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(file))),
    ),
    (byte) => byte.toString(16).padStart(2, '0'),
  )
    .join('')
    .slice(0, 8);
const versionOf = async (file: { until: string }) => `${file.until}-${await digest(file)}`;

beforeEach(() => {
  vi.setSystemTime(new Date('2100-01-01T00:00:00Z'));
  vi.spyOn(redis, 'getRedis').mockReturnValue({
    get: async () => ({ current: published, previous: null }),
  } as unknown as ReturnType<typeof redis.getRedis>);
});

afterEach(() => {
  vi.useRealTimers();
});

const ask = (version: string) =>
  GET(new Request(`http://localhost/api/city/${version}`), {
    params: Promise.resolve({ version }),
  });

describe('/api/city/[version]', () => {
  it.each([
    ['the published snapshot', published],
    ['the committed file', committed],
  ])('serves %s by its version and lets it be kept for good', async (_name, file) => {
    const response = await ask(await versionOf(file));
    expect(await response.json()).toEqual(file);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('serves no other snapshot in place of a version it does not have', async () => {
    const response = await ask('2099-12-27-cccccccc');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('finds a snapshot published after the list it holds was read', async () => {
    const next = { ...published, since: '2098-12-29', until: '2099-12-28' };
    const read = vi
      .fn()
      .mockResolvedValueOnce({ current: published, previous: null })
      .mockResolvedValue({ current: next, previous: published });
    vi.spyOn(redis, 'getRedis').mockReturnValue({ get: read } as unknown as ReturnType<
      typeof redis.getRedis
    >);
    const response = await ask(await versionOf(next));
    expect(await response.json()).toEqual(next);
  });
});
