import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const PENDING_COUNT = 20;
const SEND_DURATION_MS = 9_000;
const FUNCTION_MAX_DURATION_MS = 60_000;
const RESEND_TIMEOUT_MS = 10_000;
const TICK_MS = 1_000;
const TICK_LIMIT = 300;
const stored = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'Private message',
  receivedAt: '2026-10-24T00:00:00.000Z',
  ipHash: 'hash',
};

describe('contact retry time budget', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-24T04:00:00.000Z'));
    vi.stubEnv('CRON_SECRET', TEST_CRON_SECRET);
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    redis.recover();
    await redis.flushall();
    logs = (await import('@/tests/support/log')).spyOnLog();
    const { saveContactMessage, enqueueContact } = await import('@/features/contact/server/outbox');
    for (let i = 0; i < PENDING_COUNT; i++) {
      const id = `message-${i}`;
      await saveContactMessage(id, stored);
      expect(await enqueueContact(id, stored.receivedAt)).toBe(true);
    }
    send.mockImplementation(async () => {
      vi.advanceTimersByTime(SEND_DURATION_MS);
      return { data: { id: 'accepted' }, error: null };
    });
  });
  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('stops starting sends before the function duration limit and leaves the rest pending', async () => {
    const { GET } = await import('@/app/api/contact-retry/route');
    const startedAt = Date.now();
    const pending = GET(
      new NextRequest('http://localhost/api/contact-retry', {
        headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
      }),
    );
    let settled = false;
    const response = pending.finally(() => {
      settled = true;
    });
    for (let tick = 0; !settled && tick < TICK_LIMIT; tick++) {
      await vi.advanceTimersByTimeAsync(TICK_MS);
    }
    const body = await (await response).json();

    const elapsed = Date.now() - startedAt;
    expect(
      elapsed,
      'the last send may start only early enough to finish inside the platform limit',
    ).toBeLessThanOrEqual(FUNCTION_MAX_DURATION_MS - RESEND_TIMEOUT_MS);
    expect(body.data.sent).toBeGreaterThan(0);
    expect(body.data.sent).toBeLessThan(PENDING_COUNT);
    expect(send).toHaveBeenCalledTimes(body.data.sent);
    const { getPendingContactIds } = await import('@/features/contact/server/outbox');
    expect(await getPendingContactIds()).toHaveLength(PENDING_COUNT - body.data.sent);
    expect(logs.warn).toHaveBeenCalledWith(
      'contact retry deadline reached',
      expect.objectContaining({ remaining: PENDING_COUNT - body.data.sent }),
    );
  });
});
