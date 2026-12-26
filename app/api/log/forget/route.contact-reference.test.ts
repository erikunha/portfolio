import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const send = vi.fn();

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '192.0.2.1' },
    body: JSON.stringify(body),
  });

describe('erasing a contact message by the reference the visitor received', () => {
  beforeEach(async () => {
    vi.stubEnv('RESEND_API_KEY', 'made-up-resend-key');
    vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    redis.recover();
    await redis.flushall();
    spyOnLog();
    send.mockResolvedValue({ data: null, error: { name: 'application_error' } });
  });

  it('removes the record and the pending send', async () => {
    const { POST: contact } = await import('@/app/api/contact/route');
    const { POST: forget } = await import('@/app/api/log/forget/route');
    const queued = await contact(
      post('/api/contact', {
        name: 'Visitor',
        email: 'visitor@example.com',
        message: 'A private contact message.',
      }),
    );
    const { requestId } = (await queued.json()) as { requestId: string };
    expect(await redis.exists(`contact:msg:${requestId}`)).toBe(1);
    expect(await redis.zscore('contact:outbox', requestId)).not.toBeNull();

    const erased = await forget(post('/api/log/forget', { requestId }));

    expect(erased.status).toBe(200);
    expect(await redis.exists(`contact:msg:${requestId}`)).toBe(0);
    expect(await redis.zscore('contact:outbox', requestId)).toBeNull();
    expect(await redis.hget('contact:outbox:attempts', requestId)).toBeNull();
  });
});
