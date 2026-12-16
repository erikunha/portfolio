import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP = 'd'.repeat(16);
const REPEATS = 1000;
const store = new Map<string, unknown>();
const sscan = vi.fn();
const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({
    sscan,
    mget: async (...keys: string[]) => keys.map((key) => store.get(key) ?? null),
    pipeline: () => ({ set: vi.fn().mockReturnThis(), exec: async () => [] }),
  }),
}));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

async function run(): Promise<Response> {
  const { GET } = await import('@/app/api/error-digest/route');
  return GET(
    new NextRequest('http://localhost/api/error-digest', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

const flaggedOf = async (res: Response): Promise<number> =>
  ((await res.json()) as { data: { flagged: number } }).data.flagged;

const tail = (release: string): string => `${release}:${DAY}:${FP}`;

function seedCrawlerBookends(release: string): void {
  store.set(`err:${tail(release)}`, { message: 'TypeError: real regression', origin: 'crawler' });
  store.set(`errlast:${tail(release)}`, {
    message: 'TypeError: real regression',
    origin: 'crawler',
  });
  store.set(`errn:${tail(release)}`, REPEATS);
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  store.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(RUN_AT));
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('GET /api/error-digest untagged marker', () => {
  it('lists a fingerprint with crawler first record and newest sample when an untagged marker exists', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`]]);
    seedCrawlerBookends('r1');
    store.set(`erruntag:${tail('r1')}`, 1);
    const res = await run();
    expect(await flaggedOf(res)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('leaves out a fingerprint with crawler bookends and no untagged marker', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`]]);
    seedCrawlerBookends('r1');
    expect(await flaggedOf(await run())).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('lists the fingerprint when only one of two releases has the marker', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`, `r2:${FP}`]]);
    seedCrawlerBookends('r1');
    seedCrawlerBookends('r2');
    store.set(`erruntag:${tail('r2')}`, 1);
    expect(await flaggedOf(await run())).toBe(1);
  });

  it('lists a record written before the marker existed when its first record is untagged and its newest sample is tagged', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`]]);
    store.set(`err:${tail('r1')}`, { message: 'TypeError: real regression' });
    store.set(`errlast:${tail('r1')}`, {
      message: 'TypeError: real regression',
      origin: 'crawler',
    });
    expect(await flaggedOf(await run())).toBe(1);
  });

  it('lists a record written before the marker existed when only its first record is untagged and it has no sample', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`]]);
    store.set(`err:${tail('r1')}`, { message: 'TypeError: real regression' });
    expect(await flaggedOf(await run())).toBe(1);
  });
});
