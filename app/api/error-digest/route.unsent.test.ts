import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jobStatuses, readJobRuns } from '@/lib/server/job-runs';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-11-18T05:00:00.000Z';
const PREVIOUS_RUN = '2026-11-17T02:00:00.000Z';
const DIGEST_DAY = '2026-11-17';
const FINGERPRINT = 'a'.repeat(16);

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

async function run(): Promise<Response> {
  const { GET } = await import('./route');
  return GET(
    new NextRequest('http://localhost/api/error-digest', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

async function jobStatus() {
  return jobStatuses(await readJobRuns(), Date.now())['error-digest'];
}

describe('GET /api/error-digest without a mail key', () => {
  let logs: ReturnType<typeof spyOnLog>;

  beforeEach(async () => {
    await redis.flushall();
    await redis.set('meta:job-run:error-digest', PREVIOUS_RUN);
    logs = spyOnLog();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', undefined);
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    {
      unsent: 'a new fingerprint',
      flagged: 1,
      seed: async () => {
        await redis.sadd(`errday:${DIGEST_DAY}`, `r1:${FINGERPRINT}`);
        await redis.set(`err:r1:${DIGEST_DAY}:${FINGERPRINT}`, { message: 'boom' });
      },
    },
    {
      unsent: 'a reached report cap',
      flagged: 0,
      seed: async () => {
        await redis.set(`errcap:${DIGEST_DAY}`, 1);
      },
    },
  ])('leaves the job overdue when $unsent goes unmailed', async ({ flagged, seed }) => {
    await seed();

    const res = await run();

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { flagged, mailed: false } });
    expect(await jobStatus()).toEqual({ lastSuccessAt: PREVIOUS_RUN, overdue: true });
  });

  it('records the run of a day with nothing to report', async () => {
    const res = await run();

    expect(res.status).toBe(200);
    expect(await jobStatus()).toEqual({ lastSuccessAt: RUN_AT, overdue: false });
  });
});
