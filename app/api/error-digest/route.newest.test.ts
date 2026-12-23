import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP = 'd'.repeat(16);
const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
let logSpy: ReturnType<typeof spyOnLog>;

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

beforeEach(async () => {
  vi.clearAllMocks();
  redis.recover();
  await redis.flushall();
  logSpy = spyOnLog();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(RUN_AT));
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
});

afterEach(() => {
  logSpy.restore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('GET /api/error-digest newest sample', () => {
  it('lists a fingerprint whose first record is tagged but whose newest sample is not', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`);
    await redis.set(`err:r1:${DAY}:${FP}`, { message: 'chunk failed', origin: 'crawler' });
    await redis.set(`errlast:r1:${DAY}:${FP}`, { message: 'chunk failed' });
    const res = await run();
    expect(await flaggedOf(res)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('leaves out a fingerprint whose first record and newest sample are both tagged', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP}`);
    await redis.set(`err:r1:${DAY}:${FP}`, { message: 'chunk failed', origin: 'crawler' });
    await redis.set(`errlast:r1:${DAY}:${FP}`, { message: 'chunk failed', origin: 'foreign' });
    const res = await run();
    expect(await flaggedOf(res)).toBe(0);
  });
});
