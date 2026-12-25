import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { redis, redisModule } = await vi.hoisted(async () => {
  const { sharedFakeRedis, fakeRedisModule } = await import('@/tests/support/fake-redis');
  return { redis: sharedFakeRedis, redisModule: fakeRedisModule() };
});

const resendSendMock = vi.fn();

vi.mock('@/lib/redis/redis', () => redisModule);
vi.mock('resend', async () =>
  (await import('@/__tests__/helpers/modules')).resendModule(resendSendMock),
);

const VALID_BODY = {
  name: 'Real Name',
  email: 'real@example.com',
  message: 'A perfectly long-enough legitimate message',
};

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(async () => {
  vi.stubEnv('RESEND_API_KEY', 'fake-key-for-tests');
  redis.recover();
  redis.clearCalls();
  await redis.flushall();
  resendSendMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('/api/contact honeypot', () => {
  it('processes the submission normally when hp_check is empty', async () => {
    resendSendMock.mockResolvedValueOnce({ error: null });

    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(makeRequest({ ...VALID_BODY, hp_check: '' }));

    expect(res.status).toBe(200);
    expect(redis.callsOf('set')).toHaveLength(1);
    const { requestId } = (await res.json()) as { requestId: string };
    const { getContactMessage } = await import('@/features/contact/server/outbox');
    expect(await getContactMessage(requestId)).toEqual({
      ...VALID_BODY,
      receivedAt: expect.any(String),
    });
    expect(resendSendMock).toHaveBeenCalledOnce();
  });

  it('answers 400 rejected to a filled honeypot without storing or sending', async () => {
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(makeRequest({ ...VALID_BODY, hp_check: 'Acme' }));
    const body = (await res.json()) as { ok: boolean; requestId: string; error: { code: string } };

    expect(res.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('rejected');
    expect(res.headers.get('x-request-id')).toBe(body.requestId);
    expect(redis.callsOf('set')).toHaveLength(0);
    expect(resendSendMock).not.toHaveBeenCalled();
  });

  it('ignores a filled field_company from an older page and delivers the message', async () => {
    resendSendMock.mockResolvedValueOnce({ error: null });

    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(makeRequest({ ...VALID_BODY, field_company: 'Acme' }));
    const body = (await res.json()) as { ok: boolean; requestId: string };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    const { getContactMessage } = await import('@/features/contact/server/outbox');
    expect(await getContactMessage(body.requestId)).toEqual({
      ...VALID_BODY,
      receivedAt: expect.any(String),
    });
    expect(resendSendMock).toHaveBeenCalledOnce();
  });

  it('trips on visible text only, never on whitespace or a missing value', async () => {
    const { isHoneypotTripped } = await import('@/features/contact/model/validation');
    expect(isHoneypotTripped({ hp_check: '   ' })).toBe(false);
    expect(isHoneypotTripped({ hp_check: '\t\n' })).toBe(false);
    expect(isHoneypotTripped({ hp_check: 'x' })).toBe(true);
    expect(isHoneypotTripped({})).toBe(false);
    expect(isHoneypotTripped({ hp_check: undefined })).toBe(false);
    expect(isHoneypotTripped({ hp_check: 0 as unknown })).toBe(false);
  });
});

describe('/api/contact: rate-limit denial path', () => {
  it('sets the X-Request-Id header matching the envelope requestId', async () => {
    vi.setSystemTime(new Date('2026-01-01T00:05:00.000Z'));
    const { POST } = await import('@/app/api/contact/route');
    for (let request = 0; request < 3; request += 1) {
      const admitted = await POST(makeRequest({}));
      expect(admitted.status).toBe(400);
    }
    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(429);
    const body = (await res.json()) as { requestId: string };
    expect(res.headers.get('x-request-id')).toBe(body.requestId);
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(resendSendMock).not.toHaveBeenCalled();
    expect(redis.callsOf('set')).toHaveLength(0);
  });
});
