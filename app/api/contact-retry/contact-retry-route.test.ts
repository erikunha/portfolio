import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  driveAbortTimeoutWithFakeTimers,
  stalledUntilAborted,
} from '@/tests/mocks/stalled-resend-send';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const TEST_CRON_SECRET = 'x'.repeat(24);

const send = vi.fn();
let logs: LogSpy;
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const ID = 'message-id';
const MESSAGE_KEY = `contact:msg:${ID}`;
const OUTBOX = 'contact:outbox';
const ATTEMPTS = 'contact:outbox:attempts';
const RUN_AT = '2026-10-24T04:00:00.000Z';
const ONE_WINDOW_AND_A_MILLISECOND_AGO = Date.parse('2026-10-23T03:59:59.999Z');
const ONE_MILLISECOND_INSIDE_THE_WINDOW = Date.parse('2026-10-23T04:00:00.001Z');
const stored = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Private message',
  receivedAt: '2026-10-24T00:00:00.000Z',
  ipHash: 'hash',
};
const request = (bearer: string | null = `Bearer ${TEST_CRON_SECRET}`) =>
  new NextRequest('http://localhost/api/contact-retry', {
    headers: bearer ? { authorization: bearer } : {},
  });

describe('daily contact delivery retry', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('CRON_SECRET', TEST_CRON_SECRET);
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    redis.recover();
    await redis.flushall();
    await redis.set(MESSAGE_KEY, JSON.stringify(stored));
    await redis.zadd(OUTBOX, { score: Date.parse(stored.receivedAt), member: ID });
    redis.clearCalls();
    logs = (await import('@/tests/support/log')).spyOnLog();
    send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
  });
  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([null, 'Bearer wrong', TEST_CRON_SECRET])(
    'rejects unauthorized bearer %s before accessing Redis or Resend',
    async (bearer) => {
      const { GET } = await import('@/app/api/contact-retry/route');
      expect((await GET(request(bearer))).status).toBe(401);
      expect(redis.calls).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('rejects even a matching string when CRON_SECRET is missing', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await GET(request('Bearer '))).status).toBe(401);
  });

  it('logs a message dropped after its last attempt', async () => {
    await redis.hset(ATTEMPTS, { [ID]: 99 });
    const { GET } = await import('@/app/api/contact-retry/route');
    const body = await (await GET(request())).json();
    expect(body.data.exhausted).toBe(1);
    expect(logs.warn).toHaveBeenCalledWith(
      'contact retry dropped',
      expect.objectContaining({ msgId: 'message-id', reason: 'exhausted' }),
    );
  });

  it('mails the owner when the published city snapshot is more than 36 hours old', async () => {
    await redis.flushall();
    await redis.set('city:snapshot', {
      current: { since: '2025-10-21', until: '2026-10-20', repos: [], checks: [], items: [] },
    });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await GET(request())).status).toBe(200);
    expect(send.mock.calls.map(([mail]) => mail.subject)).toEqual([
      '[portfolio] the city snapshot is stale',
    ]);
    expect(send.mock.calls[0]?.[0].text).toContain(
      'The published city snapshot ends on 2026-10-20.',
    );
  });

  it('leaves the city alert out of a run that used its time on contacts', async () => {
    await redis.set('city:snapshot', {
      current: { since: '2025-10-21', until: '2026-10-20', repos: [], checks: [], items: [] },
    });
    send.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 45_000);
      return { data: { id: 'accepted' }, error: null };
    });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await GET(request())).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('returns zero counts for an empty outbox', async () => {
    await redis.flushall();
    const { GET } = await import('@/app/api/contact-retry/route');
    const res = await GET(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      requestId: expect.any(String),
      data: { sent: 0, failed: 0, expired: 0, exhausted: 0 },
    });
    expect(body.requestId).not.toBe('');
    expect(res.headers.get('X-Request-Id')).toBe(body.requestId);
    expect(send).not.toHaveBeenCalled();
  });

  it('counts a successful retry and removes only the outbox record', async () => {
    const { GET } = await import('@/app/api/contact-retry/route');
    const res = await GET(request());
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      requestId: expect.any(String),
      data: { sent: 1, failed: 0, expired: 0, exhausted: 0 },
    });
    expect(body.requestId).not.toBe('');
    expect(res.headers.get('X-Request-Id')).toBe(body.requestId);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        replyTo: stored.email,
        text: expect.stringContaining(stored.message),
      }),
      expect.any(Object),
    );
    expect(await redis.zscore(OUTBOX, ID)).toBeNull();
    expect(await redis.get(MESSAGE_KEY)).toEqual(expect.objectContaining({ email: stored.email }));
    expect(await redis.hget(ATTEMPTS, ID)).toBeNull();
  });

  it('counts a failed retry, records the failure and keeps pending membership without PII logs', async () => {
    await redis.hset(ATTEMPTS, { [ID]: 2 });
    send.mockResolvedValueOnce({ error: { message: `${stored.email} ${stored.message}` } });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toEqual({
      sent: 0,
      failed: 1,
      expired: 0,
      exhausted: 0,
    });
    expect(await redis.zscore(OUTBOX, ID)).not.toBeNull();
    expect(await redis.hget(ATTEMPTS, ID)).toBe(3);
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain(stored.email);
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain(stored.message);
  });

  it('counts a timeout as a failed attempt and keeps it pending', async () => {
    driveAbortTimeoutWithFakeTimers();
    send.mockImplementationOnce(stalledUntilAborted);
    const { GET } = await import('@/app/api/contact-retry/route');
    const pending = GET(request());
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await (await pending).json()).data).toEqual({
      sent: 0,
      failed: 1,
      expired: 0,
      exhausted: 0,
    });
    expect(await redis.zscore(OUTBOX, ID)).not.toBeNull();
    expect(await redis.hget(ATTEMPTS, ID)).toBe(1);
  });

  it('drops messages already at three attempts without sending', async () => {
    await redis.hset(ATTEMPTS, { [ID]: 3 });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toEqual({
      sent: 0,
      failed: 0,
      expired: 0,
      exhausted: 1,
    });
    expect(send).not.toHaveBeenCalled();
    expect(await redis.zscore(OUTBOX, ID)).toBeNull();
    expect(await redis.get(MESSAGE_KEY)).toEqual(expect.objectContaining({ email: stored.email }));
  });

  it('keeps an exhausted entry that a repeat queued again after the run read it', async () => {
    await redis.hset(ATTEMPTS, { [ID]: 3 });
    const read = redis.hget.bind(redis);
    vi.spyOn(redis, 'hget').mockImplementationOnce(async (key, field) => {
      const failures = await read(key, field);
      await redis.zadd(OUTBOX, { score: Date.parse(RUN_AT), member: ID });
      return failures;
    });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toEqual({
      sent: 0,
      failed: 0,
      expired: 0,
      exhausted: 0,
    });
    expect(await redis.zscore(OUTBOX, ID)).toBe(Date.parse(RUN_AT));
  });

  it('expires a failed message queued more than 24 hours ago, leaving it for audit', async () => {
    await redis.zadd(OUTBOX, { score: ONE_WINDOW_AND_A_MILLISECOND_AGO, member: ID });
    await redis.hset(ATTEMPTS, { [ID]: 1 });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toEqual({
      sent: 0,
      failed: 0,
      expired: 1,
      exhausted: 0,
    });
    expect(send).not.toHaveBeenCalled();
    expect(await redis.zscore(OUTBOX, ID)).toBeNull();
    expect(await redis.get(MESSAGE_KEY)).toEqual(expect.objectContaining({ email: stored.email }));
    expect(logs.warn).toHaveBeenCalledWith(
      'contact retry dropped',
      expect.objectContaining({ msgId: 'message-id', reason: 'expired' }),
    );
  });

  it.each([
    ['one millisecond short of 24 hours old', ONE_MILLISECOND_INSIDE_THE_WINDOW, 1],
    ['older than 24 hours and never tried', ONE_WINDOW_AND_A_MILLISECOND_AGO, 0],
  ])('still sends a message %s', async (_label, queuedAt, failures) => {
    await redis.zadd(OUTBOX, { score: queuedAt, member: ID });
    await redis.hset(ATTEMPTS, { [ID]: failures });
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toMatchObject({ sent: 1, expired: 0 });
  });

  it('removes orphaned pending ids without trying to send a missing message', async () => {
    await redis.del(MESSAGE_KEY);
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toMatchObject({ expired: 1 });
    expect(await redis.zscore(OUTBOX, ID)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('continues processing later ids after one message cannot be read', async () => {
    await redis.zadd(OUTBOX, { score: 1, member: 'unreadable' });
    vi.spyOn(redis, 'get').mockRejectedValueOnce(new Error(stored.email));
    const { GET } = await import('@/app/api/contact-retry/route');
    expect((await (await GET(request())).json()).data).toEqual({
      sent: 1,
      failed: 1,
      expired: 0,
      exhausted: 0,
    });
    expect(send).toHaveBeenCalledOnce();
    expect(await redis.zrange(OUTBOX, 0, -1)).toEqual(['unreadable']);
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain(stored.email);
  });
});
