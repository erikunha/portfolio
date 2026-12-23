import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP = 'd'.repeat(16);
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

beforeEach(async () => {
  vi.clearAllMocks();
  redis.recover();
  await redis.flushall();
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

const TAGGED = { message: 'chunk failed', origin: 'crawler' };
const UNTAGGED = { message: 'chunk failed' };
const MANY_REPORTS = 50;

async function seedRelease(release: string, record: object, repeats?: number): Promise<void> {
  await redis.set(`err:${release}:${DAY}:${FP}`, record);
  await redis.set(`errlast:${release}:${DAY}:${FP}`, record);
  if (repeats !== undefined) await redis.set(`errn:${release}:${DAY}:${FP}`, repeats);
}

describe('GET /api/error-digest tagging across releases', () => {
  it.each([
    ['tagged release scanned first', ['r0', 'r1']],
    ['tagged release scanned last', ['r1', 'r0']],
  ])('lists a fingerprint with an untagged release when the %s', async (_name, order) => {
    for (const release of order) await redis.sadd(`errday:${DAY}`, `${release}:${FP}`);
    await seedRelease('r0', TAGGED);
    await seedRelease('r1', UNTAGGED, MANY_REPORTS);
    const res = await run();
    expect(await flaggedOf(res)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('leaves out a fingerprint whose every release is tagged', async () => {
    await redis.sadd(`errday:${DAY}`, `r0:${FP}`, `r1:${FP}`);
    await seedRelease('r0', TAGGED);
    await seedRelease('r1', TAGGED);
    const res = await run();
    expect(await flaggedOf(res)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
