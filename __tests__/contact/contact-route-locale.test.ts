import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';

const TEST_BODY_LIMIT = 4096;

const redisSet = vi.fn();
const limit = vi.fn();
const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };

vi.mock('@/lib/redis/redis', () => ({ getRedis: () => ({ set: redisSet }) }));
vi.mock('@/lib/server/client-ip', () => ({ getClientIp: () => '127.0.0.1' }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getContactLimit: vi.fn(() => ({ limit })),
  }),
);
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: async () => 'hashed-ip' }));
vi.mock('@/lib/log/log', async () =>
  (await import('@/__tests__/helpers/modules')).logModule({
    info: logger.info,
    error: logger.error,
    warn: logger.warn,
  }),
);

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

describe('contact API error language', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    limit.mockResolvedValue({ success: true });
    redisSet.mockRejectedValue(new Error('kv down'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    [SITE_LOCALE.pt, SITE_LOCALE.pt],
    [SITE_LOCALE.en, SITE_LOCALE.en],
    [undefined, SITE_LOCALE.en],
    ['fr', SITE_LOCALE.en],
  ])('answers a storage failure for locale header %s in %s', async (header, expected) => {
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
    limit.mockResolvedValue({ success: false });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request(header));
    const body = await res.json();
    expect(res.status).toBe(429);
    expect(body.error.message).toBe(contactContent[expected].errors.rateLimited);
  });
});

describe('defineHandler rate-limit message language', () => {
  const messages = {
    [SITE_LOCALE.en]: 'too many, en',
    [SITE_LOCALE.pt]: 'muitas, pt',
  };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    limit.mockResolvedValue({ success: false });
  });

  it.each([
    [SITE_LOCALE.pt, messages[SITE_LOCALE.pt]],
    [SITE_LOCALE.en, messages[SITE_LOCALE.en]],
    [undefined, messages[SITE_LOCALE.en]],
    ['fr', messages[SITE_LOCALE.en]],
  ])('answers a denied limit for locale header %s with %s', async (header, expected) => {
    const { defineHandler } = await import('@/lib/server/route');
    const { ContactSchema } = await import('@/features/contact/model/validation');
    const handler = defineHandler({
      schema: ContactSchema,
      maxBodyBytes: TEST_BODY_LIMIT,
      rateLimit: () => ({ limit }),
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
    const { defineHandler } = await import('@/lib/server/route');
    const { ContactSchema } = await import('@/features/contact/model/validation');
    const handler = defineHandler({
      schema: ContactSchema,
      maxBodyBytes: TEST_BODY_LIMIT,
      rateLimit: () => ({ limit }),
      rateLimitErrorMessage: 'plain',
      handler: async () => new Response(null),
    });
    const res = await handler(request(SITE_LOCALE.pt));
    expect((await res.json()).error.message).toBe('plain');
  });
});

describe('contact API delivery failure', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    limit.mockResolvedValue({ success: true });
    redisSet.mockResolvedValue('OK');
  });

  it('answers a saved but undeliverable message with its own code, not the storage code', async () => {
    vi.doMock('@/features/contact/server/delivery', () => ({
      sendContactMessage: async () => false,
    }));
    vi.doMock('@/features/contact/server/outbox', () => ({
      saveContactMessage: async () => undefined,
      discardContactMessageUnlessPending: async () => 'discarded',
      enqueueContact: async () => false,
      isContactPending: async () => false,
    }));
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(request(SITE_LOCALE.pt));
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.error.code, 'the form words each failure from its code, so the codes differ').toBe(
      'delivery_unavailable',
    );
    expect(body.error.message).toBe(contactContent[SITE_LOCALE.pt].errors.retryUnavailable);
    vi.doUnmock('@/features/contact/server/delivery');
    vi.doUnmock('@/features/contact/server/outbox');
  });
});
