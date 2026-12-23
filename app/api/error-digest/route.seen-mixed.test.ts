import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP_TAGGED = 'a'.repeat(16);
const FP_UNTAGGED = 'b'.repeat(16);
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

describe('GET /api/error-digest seen markers with mixed fingerprints', () => {
  it('marks only the untagged fingerprint when a tagged one shares the day', async () => {
    await redis.sadd(`errday:${DAY}`, `r1:${FP_TAGGED}`, `r1:${FP_UNTAGGED}`);
    await redis.set(`err:r1:${DAY}:${FP_TAGGED}`, { message: 'chunk failed', origin: 'crawler' });
    await redis.set(`err:r1:${DAY}:${FP_UNTAGGED}`, { message: 'real failure' });
    await run();
    expect(await redis.exists(`errseen:${FP_TAGGED}`)).toBe(0);
    expect(await redis.get(`errseen:${FP_UNTAGGED}`)).toBe(DAY);
    expect(await redis.ttl(`errseen:${FP_UNTAGGED}`)).toBe(30 * 24 * 3600);
  });
});
