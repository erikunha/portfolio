import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const TEST_BODY_LIMIT = 4096;
const CONTACT_RATE_LIMIT = 3;
const NOW = new Date('2026-12-12T10:00:00.000Z');
const send = vi.fn();

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const validBody = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'A private contact message.',
};
const request = (locale?: string) =>
  new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(locale === undefined ? {} : { [SITE_LOCALE_HEADER]: locale }),
    },
    body: JSON.stringify(validBody),
  });

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  redis.recover();
  redis.clearCalls();
  await redis.flushall();
  send.mockResolvedValue({ data: null, error: { message: 'provider down' } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function exhaustContactLimit() {
  const { getContactLimit } = await import('@/lib/rate-limit/rate-limit');
  const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
  const key = await clientRateLimitKey(request());
  const limiter = getContactLimit();
  for (let call = 0; call < CONTACT_RATE_LIMIT; call += 1) {
    expect((await limiter.limit(key)).success).toBe(true);
  }
  return getContactLimit;
}

describe('contact API error language', () => {
  it.each([
    [SITE_LOCALE.pt, SITE_LOCALE.pt],
    [SITE_LOCALE.en, SITE_LOCALE.en],
    [undefined, SITE_LOCALE.en],
    ['fr', SITE_LOCALE.en],
  ])('answers a storage failure for locale header %s in %s', async (header, expected) => {
    redis.failCommand('set', new Error('kv down'));
    send.mockResolvedValue({ data: null, error: { message: 'provider down' } });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request(header));
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.error.message).toBe(contactContent[expected].errors.storageUnavailable);
  });

  it.each([
    [SITE_LOCALE.pt, SITE_LOCALE.pt],
    [undefined, SITE_LOCALE.en],
  ])('answers a rate limit for locale header %s in %s', async (header, expected) => {
    await exhaustContactLimit();
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request(header));
    const body = await res.json();
    expect(res.status).toBe(429);
    expect(body.error.message).toBe(contactContent[expected].errors.rateLimited);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('defineHandler rate-limit message language', () => {
  const messages = {
    [SITE_LOCALE.en]: 'too many, en',
    [SITE_LOCALE.pt]: 'muitas, pt',
  };

  it.each([
    [SITE_LOCALE.pt, messages[SITE_LOCALE.pt]],
    [SITE_LOCALE.en, messages[SITE_LOCALE.en]],
    [undefined, messages[SITE_LOCALE.en]],
    ['fr', messages[SITE_LOCALE.en]],
  ])('answers a denied limit for locale header %s with %s', async (header, expected) => {
    const getContactLimit = await exhaustContactLimit();
    const { defineHandler } = await import('@/lib/server/route');
    const { ContactSchema } = await import('@/features/contact/model/validation');
    const handler = defineHandler({
      schema: ContactSchema,
      maxBodyBytes: TEST_BODY_LIMIT,
      rateLimit: getContactLimit,
      rateLimitErrorMessage: messages,
      handler: async () => new Response(null),
    });
    const res = await handler(request(header));
    const body = await res.json();
    expect(res.status).toBe(429);
    expect(body.error.code).toBe('rate_limited');
    expect(body.error.message).toBe(expected);
  });

  it('keeps a plain string message for every locale', async () => {
    const getContactLimit = await exhaustContactLimit();
    const { defineHandler } = await import('@/lib/server/route');
    const { ContactSchema } = await import('@/features/contact/model/validation');
    const handler = defineHandler({
      schema: ContactSchema,
      maxBodyBytes: TEST_BODY_LIMIT,
      rateLimit: getContactLimit,
      rateLimitErrorMessage: 'plain',
      handler: async () => new Response(null),
    });
    const res = await handler(request(SITE_LOCALE.pt));
    expect((await res.json()).error.message).toBe('plain');
  });
});

describe('contact API delivery failure', () => {
  it('answers a saved but undeliverable message with its own code, not the storage code', async () => {
    const { CONTACT_OUTBOX_MAX, saveContactMessage, enqueueContact, contactMessageKey } =
      await import('@/features/contact/server/outbox');
    const receivedAt = NOW.toISOString();
    for (let index = 0; index < CONTACT_OUTBOX_MAX; index += 1) {
      const id = `pending-${index}`;
      await saveContactMessage(id, { ...validBody, receivedAt });
      expect(await enqueueContact(id, receivedAt)).toBe(true);
    }
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request(SITE_LOCALE.pt));
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.error.code, 'the form words each failure from its code, so the codes differ').toBe(
      'delivery_unavailable',
    );
    expect(body.error.message).toBe(contactContent[SITE_LOCALE.pt].errors.retryUnavailable);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await redis.get(contactMessageKey(body.requestId))).toBeNull();
  });
});
