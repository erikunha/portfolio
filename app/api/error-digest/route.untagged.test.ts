import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP = 'd'.repeat(16);
const REPEATS = 1000;
const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
let logs: LogSpy;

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

async function seedCrawlerBookends(release: string): Promise<void> {
  await redis.set(`err:${tail(release)}`, {
    message: 'TypeError: real regression',
    origin: 'crawler',
  });
  await redis.set(`errlast:${tail(release)}`, {
    message: 'TypeError: real regression',
    origin: 'crawler',
  });
  await redis.set(`errn:${tail(release)}`, REPEATS);
}

beforeEach(async () => {
  vi.clearAllMocks();
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  logs = spyOnLog();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(RUN_AT));
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('GET /api/error-digest untagged marker', () => {
  it('lists a fingerprint with crawler first record and newest sample when an untagged marker exists', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`);
    await seedCrawlerBookends('r1');
    await redis.set(`erruntag:${tail('r1')}`, 1);
    const res = await run();
    expect(await flaggedOf(res)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('leaves out a fingerprint with crawler bookends and no untagged marker', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`);
    await seedCrawlerBookends('r1');
    expect(await flaggedOf(await run())).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('lists the fingerprint when only one of two releases has the marker', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`, `r2:${FP}`);
    await seedCrawlerBookends('r1');
    await seedCrawlerBookends('r2');
    await redis.set(`erruntag:${tail('r2')}`, 1);
    expect(await flaggedOf(await run())).toBe(1);
  });

  it('lists a record written before the marker existed when its first record is untagged and its newest sample is tagged', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`);
    await redis.set(`err:${tail('r1')}`, { message: 'TypeError: real regression' });
    await redis.set(`errlast:${tail('r1')}`, {
      message: 'TypeError: real regression',
      origin: 'crawler',
    });
    expect(await flaggedOf(await run())).toBe(1);
  });

  it('lists a record written before the marker existed when only its first record is untagged and it has no sample', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`);
    await redis.set(`err:${tail('r1')}`, { message: 'TypeError: real regression' });
    expect(await flaggedOf(await run())).toBe(1);
  });
});
