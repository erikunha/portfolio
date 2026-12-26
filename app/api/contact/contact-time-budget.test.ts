import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  driveAbortTimeoutWithFakeTimers,
  stalledUntilAborted,
} from '@/tests/mocks/stalled-resend-send';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';
import { type RealDigests, trackRealDigests } from '@/tests/support/real-digests';

const START = new Date('2026-12-12T12:00:00.000Z');
const STEP_MS = 100;
const TICKS_PER_STEP = 5;
const CLIENT_GIVES_UP_MS = 20_000;
const SLOW_COUNTER_MS = 900;
const SLOW_WRITE_MS = 1_900;
const LIMITER_DEADLINE_MS = 1_000;
const SAVE_DEADLINE_MS = 2_000;
const RESEND_DEADLINE_MS = 10_000;
const QUEUE_DEADLINE_MS = 3_000;
const BUSY_MACHINE_DIGEST_MS = 150;

const send = vi.fn();
let POST: (req: NextRequest) => Promise<Response>;
let digests: RealDigests;

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

function post() {
  return POST(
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
}

async function realTicks() {
  for (let tick = 0; tick < TICKS_PER_STEP; tick += 1) {
    await digests.settled();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function answer(pending: Promise<Response>) {
  let response: Response | undefined;
  void pending.then((value) => {
    response = value;
  });
  await realTicks();
  while (response === undefined && Date.now() - START.getTime() < CLIENT_GIVES_UP_MS) {
    await vi.advanceTimersByTimeAsync(STEP_MS);
    await realTicks();
  }
  return {
    status: response?.status,
    code: (await response?.json())?.error?.code,
    elapsedMs: Date.now() - START.getTime(),
  };
}

beforeEach(async () => {
  vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  ({ POST } = await import('@/app/api/contact/route'));
  redis.recover();
  await redis.flushall();
  spyOnLog();
  digests = trackRealDigests();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: START });
  driveAbortTimeoutWithFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/contact time budget', () => {
  it('measures the same time when the machine is slow to hash', async () => {
    digests = trackRealDigests(BUSY_MACHINE_DIGEST_MS);
    redis.hangCommand('eval');
    redis.hangCommand('set');
    send.mockImplementation(stalledUntilAborted);

    const outcome = await answer(post());

    expect(outcome.elapsedMs).toBe(LIMITER_DEADLINE_MS + SAVE_DEADLINE_MS + RESEND_DEADLINE_MS);
  });

  it('still tries the email and answers in 13 seconds when the store says nothing', async () => {
    redis.hangCommand('eval');
    redis.hangCommand('set');
    send.mockImplementation(stalledUntilAborted);

    const outcome = await answer(post());

    expect(send).toHaveBeenCalledOnce();
    expect(outcome).toEqual({
      status: 502,
      code: 'storage_unavailable',
      elapsedMs: LIMITER_DEADLINE_MS + SAVE_DEADLINE_MS + RESEND_DEADLINE_MS,
    });
  });

  it('answers before the visitor gives up when every step is slow or silent', async () => {
    redis.delayCommand('eval', SLOW_COUNTER_MS);
    redis.delayCommand('set', SLOW_WRITE_MS);
    send.mockImplementation((payload: unknown, options?: { signal?: AbortSignal }) => {
      redis.hangCommand('eval');
      return stalledUntilAborted(payload, options);
    });

    const outcome = await answer(post());

    expect(outcome).toEqual({
      status: 502,
      code: 'delivery_unavailable',
      elapsedMs: 2 * SLOW_COUNTER_MS + SLOW_WRITE_MS + RESEND_DEADLINE_MS + QUEUE_DEADLINE_MS,
    });
  });
});
