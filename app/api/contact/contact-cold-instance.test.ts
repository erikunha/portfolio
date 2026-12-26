import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const send = vi.fn();

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

describe('POST /api/contact on a cold instance with no salt of its own', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEPLOY_SALT', '');
    vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
    spyOnLog();
  });

  afterEach(() => {
    redis.recover();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('still sends the message when the store is down', async () => {
    redis.failWith(new Error('redis down'));
    const { POST } = await import('@/app/api/contact/route');

    const res = await POST(
      new NextRequest('http://localhost/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '192.0.2.1' },
        body: JSON.stringify({
          name: 'Visitor',
          email: 'visitor@example.com',
          message: 'A private contact message.',
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
  });
});
