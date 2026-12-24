import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const DAY = '2026-11-17';
const FINGERPRINT = 'a'.repeat(16);
const REQUEST_ID = 'rid-digest';
const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-11-18T05:00:00.000Z';
const PREVIOUS_RUN = '2026-11-17T02:00:00.000Z';

const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

beforeEach(async () => {
  await redis.flushall();
  await redis.sadd(`errday:${DAY}`, `r1:${FINGERPRINT}`);
  await redis.set(`err:r1:${DAY}:${FINGERPRINT}`, { message: 'boom' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(RUN_AT));
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('CRON_SECRET', SECRET);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('says that errors went unmailed when there is no mail key', async () => {
  const logs = spyOnLog();
  const { runErrorDigest } = await import('./digest-service');

  const outcome = await runErrorDigest(REQUEST_ID);

  expect(send).not.toHaveBeenCalled();
  expect(outcome).toMatchObject({ ok: true, summary: { day: DAY, flagged: 1, mailed: false } });
  expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('RESEND_API_KEY not set'), {
    requestId: REQUEST_ID,
  });
});

async function runJob() {
  spyOnLog();
  await redis.set('meta:job-run:error-digest', PREVIOUS_RUN);
  const { GET } = await import('@/app/api/error-digest/route');
  const { jobStatuses, readJobRuns } = await import('@/lib/server/job-runs');
  const response = await GET(
    new NextRequest('http://localhost/api/error-digest', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  return {
    status: response.status,
    job: jobStatuses(await readJobRuns(), Date.now())['error-digest'],
  };
}

it('leaves the job overdue when a new fingerprint goes unmailed', async () => {
  expect(await runJob()).toEqual({
    status: 200,
    job: { lastSuccessAt: PREVIOUS_RUN, overdue: true },
  });
});

it('leaves the job overdue when a reached report cap goes unmailed', async () => {
  await redis.flushall();
  await redis.set(`errcap:${DAY}`, 1);
  expect(await runJob()).toEqual({
    status: 200,
    job: { lastSuccessAt: PREVIOUS_RUN, overdue: true },
  });
});

it('records the run of a day with nothing to report', async () => {
  await redis.flushall();
  expect(await runJob()).toEqual({
    status: 200,
    job: { lastSuccessAt: RUN_AT, overdue: false },
  });
});
