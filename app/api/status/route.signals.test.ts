import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CITY_SNAPSHOT_KEY, windowStart } from '@/features/home/github/model/city-record';
import { utcDay } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const send = vi.fn();
const psi = vi.fn();

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: () => Promise.resolve(),
}));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
vi.mock('@upstash/ratelimit', () => {
  function Ratelimit(this: object) {
    Object.assign(this, { limit: async () => ({ success: true }) });
  }
  Ratelimit.slidingWindow = () => ({});
  Ratelimit.fixedWindow = () => ({});
  return { Ratelimit };
});

const SECRET = 'cron-secret-for-tests';
const FIRST_START_MS = Date.parse('2026-12-23T04:00:00.000Z');
const HOUR_MS = 3_600_000;
const BETWEEN_TESTS_MS = 1000 * HOUR_MS;
const MSG_ID = 'b7c1d2e3-0000-4000-8000-000000000001';
const NEXT_MSG_ID = 'b7c1d2e3-0000-4000-8000-000000000002';
const OUTBOX = 'contact:outbox';
const SENDER = {
  name: 'Ada Visitor',
  email: 'ada.visitor@example.com',
  message: 'A private question about the role',
};
const PSI_CATEGORIES = {
  performance: { score: 0.99 },
  accessibility: { score: 1 },
  'best-practices': { score: 0.95 },
  seo: { score: 1 },
};
const psiAnswer = () => Response.json({ lighthouseResult: { categories: PSI_CATEGORIES } });
const ROUTES = {
  'psi-refresh': () => import('@/app/api/psi-refresh/route'),
  'contact-retry': () => import('@/app/api/contact-retry/route'),
  'error-digest': () => import('@/app/api/error-digest/route'),
} as const;
type Job = keyof typeof ROUTES;
const JOB_NAMES = Object.keys(ROUTES) as Job[];

interface JobStatus {
  lastSuccessAt: string | null;
  overdue: boolean | null;
}
interface Signals {
  jobs: Record<Job, JobStatus> | null;
  contactGiveUps: number | null;
}

let logs: LogSpy;
let started: string;
let testsRun = 0;

async function runJob(job: Job): Promise<Response> {
  const { GET } = await ROUTES[job]();
  return GET(
    new NextRequest(`http://localhost/api/${job}`, {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

async function readStatus(): Promise<{ body: Signals; text: string }> {
  const { GET } = await import('@/app/api/status/route');
  const res = await GET(new NextRequest('http://localhost/api/status'));
  expect(res.status).toBe(200);
  const text = await res.text();
  return { body: JSON.parse(text) as Signals, text };
}

async function queueMessage(ageMs: number, msgId = MSG_ID): Promise<void> {
  const receivedAt = new Date(Date.now() - ageMs).toISOString();
  await redis.set(`contact:msg:${msgId}`, JSON.stringify({ ...SENDER, receivedAt }));
  await redis.zadd(OUTBOX, { score: Date.parse(receivedAt), member: msgId });
  await redis.hset('contact:outbox:attempts', { [msgId]: 1 });
}

async function publishCity(): Promise<void> {
  const until = utcDay(new Date(Date.now() - 24 * HOUR_MS));
  const current = { since: windowStart(until), until, repos: [], checks: [], items: [] };
  await redis.set(CITY_SNAPSHOT_KEY, { current, previous: null });
}

const advanceHours = (hours: number) => vi.setSystemTime(Date.now() + hours * HOUR_MS);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(FIRST_START_MS + testsRun++ * BETWEEN_TESTS_MS);
  started = new Date().toISOString();
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token-for-tests');
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
  vi.stubEnv('PSI_API_KEY', 'psi-key-for-tests');
  vi.stubGlobal('fetch', psi);
  redis.recover();
  await redis.flushall();
  await publishCity();
  redis.clearCalls();
  logs = spyOnLog();
  send.mockReset().mockResolvedValue({ data: { id: 'mail-id' }, error: null });
  psi.mockReset().mockImplementation(async () => psiAnswer());
});

afterEach(() => {
  logs.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('GET /api/status scheduled jobs', () => {
  it('reports each job as healthy with the time of the run it just completed', async () => {
    for (const job of JOB_NAMES) expect((await runJob(job)).status).toBe(200);

    const { body } = await readStatus();

    const healthy = { lastSuccessAt: started, overdue: false };
    expect(body.jobs).toEqual({
      'psi-refresh': healthy,
      'contact-retry': healthy,
      'error-digest': healthy,
    });
    expect(body.contactGiveUps).toBe(0);
  });

  it('reports a job with no recorded run as unknown, not as healthy', async () => {
    await runJob('contact-retry');

    const { body } = await readStatus();

    expect(body.jobs?.['psi-refresh']).toEqual({ lastSuccessAt: null, overdue: null });
    expect(body.jobs?.['error-digest']).toEqual({ lastSuccessAt: null, overdue: null });
    expect(body.jobs?.['contact-retry'].overdue).toBe(false);
  });

  it('says which job is overdue for its own schedule', async () => {
    for (const job of JOB_NAMES) await runJob(job);
    advanceHours(15);

    const { body } = await readStatus();

    expect(body.jobs?.['contact-retry']).toEqual({ lastSuccessAt: started, overdue: true });
    expect(body.jobs?.['psi-refresh'].overdue).toBe(false);
    expect(body.jobs?.['error-digest'].overdue).toBe(false);
  });

  it('reports the daily jobs as overdue once their day has passed', async () => {
    for (const job of JOB_NAMES) await runJob(job);
    advanceHours(27);

    const { body } = await readStatus();

    expect(body.jobs?.['psi-refresh'].overdue).toBe(true);
    expect(body.jobs?.['error-digest'].overdue).toBe(true);
  });

  it('reports neither jobs nor give-ups as healthy when Redis cannot be read', async () => {
    for (const job of JOB_NAMES) await runJob(job);
    redis.failWith(new Error('connection refused'));

    const { body } = await readStatus();

    expect(body.jobs).toBeNull();
    expect(body.contactGiveUps).toBeNull();
  });

  it('keeps reading Redis after a failed read instead of caching the failure', async () => {
    await runJob('contact-retry');
    redis.failWith(new Error('connection refused'));
    await readStatus();
    redis.recover();

    const { body } = await readStatus();

    expect(body.jobs?.['contact-retry'].overdue).toBe(false);
    expect(body.contactGiveUps).toBe(0);
  });

  it('still reports the jobs when only the give-ups cannot be read, and retries them', async () => {
    await runJob('contact-retry');
    redis.failCommand('zrange', new Error('read refused'));
    const partial = (await readStatus()).body;
    redis.recover();

    expect(partial.jobs?.['contact-retry'].overdue).toBe(false);
    expect(partial.contactGiveUps).toBeNull();
    expect((await readStatus()).body.contactGiveUps).toBe(0);
  });

  it('reads the job records and the give-ups once for two requests inside the cache window', async () => {
    await readStatus();
    await readStatus();

    expect(redis.callsOf('mget')).toHaveLength(1);
    expect(redis.callsOf('zrange')).toHaveLength(1);
  });

  it('does not record a psi refresh in which a strategy failed', async () => {
    psi.mockResolvedValueOnce(new Response('bad request', { status: 400 }));
    expect((await runJob('psi-refresh')).status).toBe(500);

    const { body } = await readStatus();

    expect(body.jobs?.['psi-refresh']).toEqual({ lastSuccessAt: null, overdue: null });
  });

  it('does not record an error digest that could not send its mail', async () => {
    const yesterday = utcDay(new Date(Date.now() - 24 * HOUR_MS));
    await redis.set(`err:r1:${yesterday}:aaaaaaaaaaaaaaaa`, { message: 'boom', level: 'error' });
    await redis.sadd(`errday:${yesterday}`, 'r1:aaaaaaaaaaaaaaaa');
    send.mockResolvedValue({ data: null, error: { message: 'resend down' } });
    expect((await runJob('error-digest')).status).toBe(502);

    const { body } = await readStatus();

    expect(body.jobs?.['error-digest']).toEqual({ lastSuccessAt: null, overdue: null });
  });

  it.each(JOB_NAMES)('lets %s succeed when its run cannot be recorded', async (job) => {
    const write = redis.set.bind(redis);
    vi.spyOn(redis, 'set').mockImplementation(async (key, value, options) => {
      if (key.startsWith('meta:job-run:')) throw new Error('write refused');
      return write(key, value, options);
    });

    expect((await runJob(job)).status).toBe(200);

    expect(logs.error).toHaveBeenCalledWith(
      'job run could not be recorded',
      expect.objectContaining({ job }),
    );
  });
});

describe('GET /api/status contact give-ups', () => {
  it('raises a signal when the retry gives up on a message after its 24 hours', async () => {
    await queueMessage(25 * HOUR_MS);
    await runJob('contact-retry');

    const { body } = await readStatus();

    expect(body.contactGiveUps).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('answers 0 once the owner clears the list, then 1 for the next message given up', async () => {
    await queueMessage(25 * HOUR_MS);
    await runJob('contact-retry');
    expect((await readStatus()).body.contactGiveUps).toBe(1);

    await redis.zrem('contact:outbox:gave-up', MSG_ID);
    advanceHours(1);
    expect((await readStatus()).body.contactGiveUps).toBe(0);

    await queueMessage(25 * HOUR_MS, NEXT_MSG_ID);
    await runJob('contact-retry');
    advanceHours(1);
    expect((await readStatus()).body.contactGiveUps).toBe(1);
  });

  it('raises a signal when the retry gives up after its last attempt', async () => {
    await queueMessage(HOUR_MS);
    await redis.hset('contact:outbox:attempts', { [MSG_ID]: 3 });
    await runJob('contact-retry');

    expect((await readStatus()).body.contactGiveUps).toBe(1);
  });

  it('shows no data of the given-up message in the response', async () => {
    await queueMessage(25 * HOUR_MS);
    await runJob('contact-retry');

    const { body, text } = await readStatus();

    expect(body.contactGiveUps).toBe(1);
    for (const secret of [...Object.values(SENDER), MSG_ID]) expect(text).not.toContain(secret);
  });

  it('stays quiet for a delivered message and for one still waiting', async () => {
    await queueMessage(HOUR_MS);
    send.mockResolvedValueOnce({ data: null, error: { message: 'resend down' } });
    await runJob('contact-retry');
    advanceHours(1);
    expect((await readStatus()).body.contactGiveUps).toBe(0);

    await runJob('contact-retry');
    advanceHours(1);

    expect((await readStatus()).body.contactGiveUps).toBe(0);
    expect(await redis.zscore(OUTBOX, MSG_ID)).toBeNull();
  });

  it('stays quiet for an outbox id whose message no longer exists', async () => {
    await redis.zadd(OUTBOX, { score: 1, member: MSG_ID });
    await runJob('contact-retry');

    expect((await readStatus()).body.contactGiveUps).toBe(0);
  });
});
