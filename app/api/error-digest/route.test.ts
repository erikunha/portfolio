import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-11-18T05:00:00.000Z';
const DIGEST_DAY = '2026-11-17';
const SEEN_TTL_SECONDS = 2_592_000;
const OVER_THRESHOLD = 20;
const FP_A = 'a'.repeat(16);
const FP_B = 'b'.repeat(16);

let logSpy: ReturnType<typeof spyOnLog>;
const INDEX = `errday:${DIGEST_DAY}`;
const send = vi.fn(
  async (): Promise<{ data: { id: string } | null; error: { message: string } | null }> => ({
    data: { id: 'mail-id' },
    error: null,
  }),
);

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const errKey = (release: string, fingerprint: string) =>
  `err:${release}:${DIGEST_DAY}:${fingerprint}`;
const countKey = (release: string, fingerprint: string) =>
  `errn:${release}:${DIGEST_DAY}:${fingerprint}`;

async function seed(
  release: string,
  fingerprint: string,
  message: string,
  repeats = 0,
): Promise<void> {
  await redis.set(errKey(release, fingerprint), { message, level: 'error' });
  if (repeats > 0) await redis.set(countKey(release, fingerprint), repeats);
  await redis.sadd(INDEX, `${release}:${fingerprint}`);
}

function request(authorization: string | null): NextRequest {
  return new NextRequest('http://localhost/api/error-digest', {
    method: 'GET',
    headers: authorization ? { authorization } : {},
  });
}

async function run(authorization: string | null = `Bearer ${SECRET}`): Promise<Response> {
  const { GET } = await import('@/app/api/error-digest/route');
  return GET(request(authorization));
}

const mailText = (): string => (send.mock.calls[0] as unknown as [{ text: string }])[0].text;

describe('GET /api/error-digest', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logSpy = spyOnLog();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');

    send.mockResolvedValue({ data: { id: 'mail-id' }, error: null });
  });

  afterEach(() => {
    logSpy.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('tells the cron caller which part failed, with a fixed code and message', async () => {
    await seed('r1', FP_A, 'm');
    redis.failWith(new Error('kv down'));
    const storage = await run();
    expect(storage.status).toBe(503);
    expect(await storage.json()).toMatchObject({
      ok: false,
      error: { code: 'storage_unavailable', message: 'storage unavailable' },
    });

    redis.recover();
    send.mockResolvedValueOnce({ data: null, error: { message: 'resend down' } });
    const mail = await run();
    expect(mail.status).toBe(502);
    expect(await mail.json()).toMatchObject({
      ok: false,
      error: { code: 'mail_failed', message: 'digest mail failed' },
    });
  });

  it.each([
    ['no authorization header', null],
    ['a wrong secret', 'Bearer not-the-secret-at-all-0000'],
  ])('answers 401 with %s and touches nothing', async (_name, authorization) => {
    const res = await run(authorization);
    expect(res.status).toBe(401);
    expect(redis.calls).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('reads only the index of the previous UTC day', async () => {
    await run();
    expect(redis.callsOf('sscan').map((call) => call.args)).toEqual([
      [INDEX, '0', expect.any(Object)],
    ]);
  });

  it('forwards the cursor returned by Redis after an empty page', async () => {
    const scan = vi.spyOn(redis, 'sscan').mockResolvedValueOnce(['7', []]);
    try {
      await run();
      expect(scan.mock.calls.map(([, cursor]) => cursor)).toEqual(['0', '7']);
    } finally {
      scan.mockRestore();
    }
  });

  it('follows the index cursor until it returns to 0', async () => {
    const pageSize = 200;
    await seed('r1', FP_A, 'first');
    for (let i = 1; i < pageSize; i++) await redis.sadd(INDEX, `r${i + 1}:${FP_A}`);
    await seed('r1', FP_B, 'second');
    await run();
    expect(redis.callsOf('sscan').map((call) => call.args[1])).toEqual(['0', String(pageSize)]);
    expect(mailText()).toContain(FP_A);
    expect(mailText()).toContain(FP_B);
  });

  it('mails a fingerprint it has not seen before, with its count and message', async () => {
    await seed('r1', FP_A, 'x is undefined', 4);
    const res = await run();
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
    expect(mailText()).toContain(FP_A);
    expect(mailText()).toContain('x is undefined');
    expect(mailText()).toMatch(/\b5x/);
  });

  it('sums the record and its counter, and joins releases, per fingerprint', async () => {
    await seed('r1', FP_A, 'same error', 2);
    await seed('r2', FP_A, 'same error', 6);
    await run();
    expect(mailText().match(new RegExp(FP_A, 'g'))).toHaveLength(1);
    expect(mailText()).toMatch(/\b10x/);
    expect(mailText()).toContain('r1');
    expect(mailText()).toContain('r2');
  });

  it('does not mail a known fingerprint under the threshold, and still refreshes its marker', async () => {
    await seed('r1', FP_A, 'known', OVER_THRESHOLD - 2);
    await redis.set(`errseen:${FP_A}`, DIGEST_DAY);
    const res = await run();
    expect(res.status).toBe(200);
    expect(send).not.toHaveBeenCalled();
    expect(await redis.get(`errseen:${FP_A}`)).toBe(DIGEST_DAY);
    expect(await redis.ttl(`errseen:${FP_A}`)).toBe(SEEN_TTL_SECONDS);
  });

  it('mails a known fingerprint once its count reaches the threshold', async () => {
    await seed('r1', FP_A, 'noisy', OVER_THRESHOLD - 1);
    await redis.set(`errseen:${FP_A}`, DIGEST_DAY);
    await run();
    expect(send).toHaveBeenCalledOnce();
    expect(mailText()).toContain(FP_A);
  });

  it('lists only the new and over-threshold fingerprints in a mixed day', async () => {
    await seed('r1', FP_A, 'quiet known', 1);
    await seed('r1', FP_B, 'brand new', 0);
    await redis.set(`errseen:${FP_A}`, DIGEST_DAY);
    await run();
    expect(mailText()).toContain(FP_B);
    expect(mailText()).not.toContain(FP_A);
  });

  it('marks every fingerprint seen for 30 days after a successful mail', async () => {
    await seed('r1', FP_A, 'm');
    await run();
    expect(await redis.get(`errseen:${FP_A}`)).toBe(DIGEST_DAY);
    expect(await redis.ttl(`errseen:${FP_A}`)).toBe(SEEN_TTL_SECONDS);
  });

  it('keeps the fingerprint new for tomorrow when the mail fails', async () => {
    await seed('r1', FP_A, 'm');
    send.mockResolvedValueOnce({ data: null, error: { message: 'resend down' } });
    const res = await run();
    expect(res.status).toBe(502);
    expect(await redis.get(`errseen:${FP_A}`)).toBeNull();
  });

  it('sends nothing on a day without error records', async () => {
    const res = await run();
    expect(res.status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it('answers 503 when the day index cannot be read', async () => {
    redis.failWith(new Error('kv down'));
    const res = await run();
    expect(res.status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['the records cannot be read', 'redis', 503, 'storage_unavailable', 'storage'],
    ['the mail is refused', 'mail', 502, 'mail_failed', 'mail'],
  ])('names the failed part when %s', async (_name, part, status, code, word) => {
    await seed('r1', FP_A, 'm');
    if (part === 'redis') redis.failWith(new Error('kv down'));
    else send.mockResolvedValueOnce({ data: null, error: { message: 'resend down' } });
    const res = await run();
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code, message: expect.stringContaining(word) },
    });
  });

  it('is registered as one daily cron in vercel.json, after the UTC day it digests has ended', () => {
    const config = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as {
      crons: { path: string; schedule: string }[];
    };
    const entries = config.crons.filter((cron) => cron.path === '/api/error-digest');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });
});
