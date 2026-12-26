import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const send = vi.fn();

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const MESSAGE = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'A message that is sent twice.',
};

const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '192.0.2.1' },
    body: JSON.stringify(body),
  });

describe('a repeat after an erasure that deleted the record and left the pending entry', () => {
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

  it('is not answered as queued when the repeat can be neither stored nor sent', async () => {
    const { POST: contact } = await import('@/app/api/contact/route');
    const { POST: forget } = await import('@/app/api/log/forget/route');
    const first = await contact(post('/api/contact', MESSAGE));
    const { requestId } = (await first.json()) as { requestId: string };

    redis.failCommand('zrem', new Error('connection lost'));
    const erased = await forget(post('/api/log/forget', { requestId }));
    redis.recover();

    expect(erased.status).toBe(503);
    expect(await redis.exists(`contact:msg:${requestId}`)).toBe(0);
    expect(await redis.zscore('contact:outbox', requestId)).not.toBeNull();

    redis.failCommand('set', new Error('write refused'));
    const repeat = await contact(post('/api/contact', MESSAGE));

    expect(repeat.status).toBe(502);
    expect(await repeat.json()).toMatchObject({
      requestId,
      error: { code: 'storage_unavailable' },
    });
  });
});
