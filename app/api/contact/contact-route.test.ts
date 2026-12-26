import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import {
  driveAbortTimeoutWithFakeTimers,
  stalledUntilAborted,
} from '@/tests/mocks/stalled-resend-send';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const send = vi.fn();
let logger: LogSpy;

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
);
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const messageWrites = () =>
  redis.callsOf('set').filter(({ args }) => String(args[0]).startsWith('contact:msg:'));
const outboxWrites = () =>
  redis
    .callsOf('eval')
    .filter(({ args }) => Array.isArray(args[1]) && args[1][0] === 'contact:outbox');

async function fillOutbox() {
  const { CONTACT_OUTBOX_MAX } = await import('@/features/contact/server/outbox');
  for (let index = 0; index < CONTACT_OUTBOX_MAX; index += 1) {
    await redis.zadd('contact:outbox', { score: index, member: `pending-${index}` });
  }
}

async function exhaustRateLimit(req: NextRequest, kind: 'contact' | 'forget') {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:05:00.000Z') });
  const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
  const { getContactLimit, getForgetLimit } = await import('@/lib/rate-limit/rate-limit');
  const { FORGET_WINDOW_REQUESTS } = await import('@/lib/rate-limit/forget-limits');
  const limiter = kind === 'contact' ? getContactLimit() : getForgetLimit();
  const key = await clientRateLimitKey(req);
  const count = kind === 'contact' ? 3 : FORGET_WINDOW_REQUESTS;
  for (let index = 0; index < count; index += 1) {
    expect((await limiter.limit(key)).success).toBe(true);
  }
}

const validBody = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'A private contact message.',
};
const request = (body: unknown = validBody, ip = '192.0.2.1') =>
  new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-test-salt');
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  logger = (await import('@/tests/support/log')).spyOnLog();
  send.mockReset();
  send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
});
afterEach(() => {
  logger.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('contact delivery outcome', () => {
  it('rejects a filled honeypot without delay, saving or sending', async () => {
    vi.useFakeTimers();
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request({ ...validBody, hp_check: 'bot' }));
    const body = (await res.json()) as { requestId: string };

    expect(res.status).toBe(400);
    expect(body).toEqual({
      ok: false,
      requestId: expect.any(String),
      error: { code: 'rejected', message: 'request rejected' },
    });
    expect(res.headers.get('x-request-id')).toBe(body.requestId);
    expect(logger.warn).toHaveBeenCalledWith('contact honeypot tripped', {
      requestId: body.requestId,
    });
    expect(messageWrites()).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
    expect(outboxWrites()).toHaveLength(0);
  });

  it('sends the message without a copy and says sent when KV fails', async () => {
    redis.failCommand('set', new Error(validBody.email));
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
    expect(outboxWrites()).toHaveLength(0);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(validBody.email);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(validBody.email);
  });

  it('returns storage_unavailable without queuing when KV and the email both fail', async () => {
    redis.failCommand('set', new Error(validBody.email));
    send.mockResolvedValue({ data: null, error: { message: 'provider down' } });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: 'storage_unavailable', message: contactContent.en.errors.storageUnavailable },
    });
    expect(send).toHaveBeenCalledOnce();
    expect(await redis.zrange('contact:outbox', 0, -1)).toEqual([]);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(validBody.email);
  });

  it('stops sending without a copy after 20 messages from one instance', async () => {
    redis.failCommand('set', new Error('kv down'));
    const { POST } = await import('@/app/api/contact/route');
    const statuses: number[] = [];
    for (let visitor = 1; visitor <= 21; visitor += 1) {
      statuses.push((await POST(request(validBody, `198.51.100.${visitor}`))).status);
    }

    expect(statuses).toEqual([...Array.from({ length: 20 }, () => 200), 502]);
    expect(send).toHaveBeenCalledTimes(20);
  });

  it('mails a pasted name with a line break as one line', async () => {
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request({ ...validBody, name: 'Ana\r\nMaria' }));
    expect(res.status).toBe(200);
    const subject = String(send.mock.calls[0]?.[0].subject);
    expect(subject.endsWith('Ana Maria')).toBe(true);
    expect(subject).not.toMatch(/[\r\n]/);
  });

  it('reports 200 with requestId only after Resend accepts', async () => {
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, requestId: expect.any(String) });
    expect(res.headers.get('x-request-id')).toBe(body.requestId);
    const [key, stored, options] = messageWrites()[0]?.args ?? [];
    expect(key).toBe(`contact:msg:${body.requestId}`);
    expect(send.mock.calls[0]?.[0].text).toContain(`Ref: ${body.requestId}`);
    expect(JSON.parse(String(stored))).toMatchObject({
      ...validBody,
      receivedAt: expect.any(String),
    });
    expect(options).toEqual({ ex: 7_776_000, nx: true });
    expect(await redis.get(String(key))).toMatchObject(validBody);
    expect(send).toHaveBeenCalledOnce();
    expect(outboxWrites()).toHaveLength(0);
  });

  it.each(['returned error', 'rejected request', 'missing configuration'])(
    'keeps KV and queues on %s',
    async (failure) => {
      if (failure === 'returned error')
        send.mockResolvedValueOnce({ data: null, error: { message: validBody.email } });
      if (failure === 'rejected request') send.mockRejectedValueOnce(new Error(validBody.message));
      if (failure === 'missing configuration') vi.stubEnv('RESEND_API_KEY', '');
      const { POST } = await import('@/app/api/contact/route');
      const res = await POST(request());
      const body = await res.json();
      expect(res.status).toBe(202);
      expect(body).toMatchObject({
        ok: false,
        requestId: expect.any(String),
        error: { code: 'queued' },
      });
      expect(res.headers.get('x-request-id')).toBe(body.requestId);
      expect(messageWrites()).toHaveLength(1);
      const [key, value] = messageWrites()[0]?.args ?? [];
      const msgId = String(key).replace('contact:msg:', '');
      expect(msgId).toBe(body.requestId);
      const stored = JSON.parse(String(value));
      const { CONTACT_OUTBOX_MAX } = await import('@/features/contact/server/outbox');
      expect(outboxWrites()[0]?.args).toEqual([
        expect.any(String),
        ['contact:outbox', 'contact:outbox:attempts', `contact:msg:${msgId}`],
        [msgId, String(Date.parse(stored.receivedAt)), String(CONTACT_OUTBOX_MAX), '0'],
      ]);
      expect(await redis.get(`contact:msg:${msgId}`)).toEqual(stored);
      expect(await redis.zscore('contact:outbox', msgId)).toBe(Date.parse(stored.receivedAt));
      expect(await redis.hget('contact:outbox:attempts', msgId)).toBe(0);
      expect(outboxWrites()).toHaveLength(1);
      const logs = JSON.stringify(logger.error.mock.calls);
      expect(logs).not.toContain(validBody.email);
      expect(logs).not.toContain(validBody.message);
    },
  );

  it('queues after ten seconds when Resend never responds and clears its timer', async () => {
    vi.useFakeTimers();
    driveAbortTimeoutWithFakeTimers();
    const entered = Promise.withResolvers<void>();
    send.mockImplementationOnce((payload, options) => {
      entered.resolve();
      return stalledUntilAborted(payload, options);
    });
    const { POST } = await import('@/app/api/contact/route');
    let settled = false;
    const pending = POST(request()).then((res) => {
      settled = true;
      return res;
    });
    await entered.promise;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const res = await pending;
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ error: { code: 'queued' } });
    expect(messageWrites()).toHaveLength(1);
    expect(outboxWrites()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('refuses to queue past the outbox cap instead of growing it without bound', async () => {
    send.mockResolvedValueOnce({ error: { message: 'unavailable' } });
    await fillOutbox();
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: 'delivery_unavailable' } });
    expect(logger.warn).toHaveBeenCalledWith(
      'contact outbox full',
      expect.objectContaining({ msgId: expect.any(String) }),
    );
  });

  it('deletes the stored message when delivery failed and the outbox is full', async () => {
    send.mockResolvedValueOnce({ error: { message: 'unavailable' } });
    await fillOutbox();
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    const { requestId } = (await res.json()) as { requestId: string };

    expect(await redis.get(`contact:msg:${requestId}`)).toBeNull();
  });

  it('deletes the stored message when delivery failed and the outbox write throws', async () => {
    send.mockImplementationOnce(async () => {
      vi.spyOn(redis, 'eval').mockRejectedValueOnce(new Error('redis down'));
      return { error: { message: 'unavailable' } };
    });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    const { requestId } = (await res.json()) as { requestId: string };

    expect(await redis.get(`contact:msg:${requestId}`)).toBeNull();
  });

  it('keeps the stored message when the delivery failure was queued for retry', async () => {
    send.mockResolvedValueOnce({ error: { message: 'unavailable' } });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());

    expect(res.status).toBe(202);
    const { requestId } = await res.json();
    expect(await redis.get(`contact:msg:${requestId}`)).toMatchObject(validBody);
    expect(await redis.zscore('contact:outbox', requestId)).not.toBeNull();
    expect(outboxWrites()).toHaveLength(1);
  });

  it('still answers 502 when deleting the stored message fails', async () => {
    await fillOutbox();
    send.mockImplementationOnce(async () => {
      const evaluate = redis.eval.bind(redis);
      vi.spyOn(redis, 'eval')
        .mockImplementationOnce(evaluate)
        .mockRejectedValueOnce(new Error('redis down'));
      return { error: { message: 'unavailable' } };
    });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());

    expect(res.status).toBe(502);
    expect(logger.error).toHaveBeenCalledWith(
      'contact message cleanup failed',
      expect.objectContaining({ msgId: expect.any(String) }),
    );
  });

  it('does not promise automatic retry when adding to the outbox fails', async () => {
    send.mockImplementationOnce(async () => {
      vi.spyOn(redis, 'eval').mockRejectedValueOnce(new Error('redis down'));
      return { error: { message: 'unavailable' } };
    });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request());
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: 'delivery_unavailable' } });
  });

  it.each([
    {
      body: { ...validBody, email: 'invalid' },
      allowed: true,
      status: 400,
      code: 'validation_failed',
    },
    { body: validBody, allowed: false, status: 429, code: 'rate_limited' },
  ])('preserves $code before storage and delivery', async ({ body, allowed, status, code }) => {
    if (!allowed) await exhaustRateLimit(request(), 'contact');
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request(body));
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code, message: expect.any(String) } });
    expect(messageWrites()).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('/api/log/forget for a contact message', () => {
  const REF = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
  beforeEach(async () => {
    await redis.set(`contact:msg:${REF}`, validBody);
    await redis.zadd('contact:outbox', { score: 1, member: REF });
    await redis.hset('contact:outbox:attempts', { [REF]: 1 });
    redis.clearCalls();
  });

  const forget = (body: unknown) =>
    new NextRequest('http://localhost/api/log/forget', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('deletes the stored message and its outbox entry for the ref', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(forget({ requestId: REF }));

    expect(res.status).toBe(200);
    const deleted = redis
      .callsOf('del')
      .flatMap(({ args }) => args)
      .map(String);
    expect(deleted).toContain(`contact:msg:${REF}`);
    expect(await redis.zscore('contact:outbox', REF)).toBeNull();
    expect(await redis.hget('contact:outbox:attempts', REF)).toBeNull();
    expect(await redis.get(`contact:msg:${REF}`)).toBeNull();
  });

  it('erases the stored message when the ref is sent in upper case', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(forget({ requestId: REF.toUpperCase() }));

    expect(res.status).toBe(200);
    const deleted = redis
      .callsOf('del')
      .flatMap(({ args }) => args)
      .map(String);
    expect(deleted).toContain(`contact:msg:${REF}`);
    expect(deleted.some((key) => key !== key.toLowerCase())).toBe(false);
    expect(await redis.zscore('contact:outbox', REF)).toBeNull();
  });

  it('answers a known and an unknown ref the same and never echoes stored content', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const known = await POST(forget({ requestId: REF }));
    const unknown = await POST(forget({ requestId: '11111111-2222-4333-8444-555555555555' }));

    expect(unknown.status).toBe(known.status);
    const knownBody = await known.json();
    const unknownBody = await unknown.json();
    expect(Object.keys(unknownBody).sort()).toEqual(Object.keys(knownBody).sort());
    expect(JSON.stringify(knownBody)).not.toContain('Visitor');
  });

  it.each(['../contact:outbox', 'contact:outbox', `${REF}*`, 'x'.repeat(40)])(
    'rejects a ref that is not a UUID before building any key (%s)',
    async (requestId) => {
      const { POST } = await import('@/app/api/log/forget/route');
      const res = await POST(forget({ requestId }));

      expect(res.status).toBe(400);
      expect(redis.callsOf('del')).toHaveLength(0);
      expect(await redis.zscore('contact:outbox', REF)).toBe(1);
      expect(await redis.hget('contact:outbox:attempts', REF)).toBe(1);
    },
  );

  it('keeps the forget rate limit', async () => {
    await exhaustRateLimit(forget({ requestId: REF }), 'forget');
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(forget({ requestId: REF }));

    expect(res.status).toBe(429);
    expect(redis.callsOf('del')).toHaveLength(0);
  });

  it('answers 503 and keeps the outbox entry when the delete fails', async () => {
    redis.failCommand('del', new Error('kv down'));
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(forget({ requestId: REF }));

    expect(res.status).toBe(503);
    expect(await redis.zscore('contact:outbox', REF)).toBe(1);
    expect(await redis.hget('contact:outbox:attempts', REF)).toBe(1);
  });
});
