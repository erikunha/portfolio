import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const TEST_CRON_SECRET = 'x'.repeat(24);
const RESEND_IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1_000;
const CRON_RUN_AT = '2026-11-13T04:00:00.000Z';

const send = vi.fn();
let logs: LogSpy;
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const stored = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Private message',
  ipHash: 'hash',
};

function receivedAgo(ms: number): string {
  return new Date(Date.parse(CRON_RUN_AT) - ms).toISOString();
}

async function runRetry(receivedAt: string): Promise<{ sent: number; expired: number }> {
  const { saveContactMessage, enqueueContact, getContactQueuedAt, recordContactFailure } =
    await import('@/features/contact/server/outbox');
  const id = 'message-id';
  await saveContactMessage(id, { ...stored, receivedAt });
  expect(await enqueueContact(id, receivedAt)).toBe(true);
  expect(await getContactQueuedAt(id)).not.toBeNull();
  expect(await recordContactFailure(id, Date.parse(receivedAt))).toBe(true);
  const { GET } = await import('@/app/api/contact-retry/route');
  const res = await GET(
    new NextRequest('http://localhost/api/contact-retry', {
      headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
    }),
  );
  expect(await getContactQueuedAt(id)).toBeNull();
  return (await res.json()).data;
}

describe('contact retry stays inside the provider idempotency window', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(CRON_RUN_AT));
    vi.stubEnv('CRON_SECRET', TEST_CRON_SECRET);
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    redis.recover();
    await redis.flushall();
    logs = (await import('@/tests/support/log')).spyOnLog();
    send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
  });
  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('does not resend a message that already failed once the idempotency key could have expired', async () => {
    const data = await runRetry(receivedAgo(RESEND_IDEMPOTENCY_WINDOW_MS + 1));

    expect(
      send,
      'a delivered-but-timed-out send retried after the key expired would email twice',
    ).not.toHaveBeenCalled();
    expect(data).toMatchObject({ sent: 0, expired: 1 });
  });

  it('resends a message still inside the window under the same idempotency key', async () => {
    const data = await runRetry(receivedAgo(RESEND_IDEMPOTENCY_WINDOW_MS - 1));

    expect(data).toMatchObject({ sent: 1, expired: 0 });
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ idempotencyKey: 'contact:message-id' }),
    );
  });
});
