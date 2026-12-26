import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  driveAbortTimeoutWithFakeTimers,
  stalledUntilAborted,
} from '@/tests/mocks/stalled-resend-send';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';
import {
  answerOnFakeClock,
  type RealDigests,
  realTicks,
  trackRealDigests,
} from '@/tests/support/real-digests';

const START = new Date('2026-12-12T12:00:00.000Z');
const CLIENT_GIVES_UP_MS = 20_000;
const LATE_SAVE_MS = 2_500;
const LATE_QUEUE_MS = 3_500;
const PAST_RETRY_WINDOW_MS = 25 * 60 * 60 * 1_000;
const BUSY_MACHINE_DIGEST_MS = 60;

const send = vi.fn();
const inbox = new Map<string, { subject: string }>();
let POST: (req: NextRequest) => Promise<Response>;
let digests: RealDigests;

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const VISITOR = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'A private contact message.',
};

type SendOptions = { idempotencyKey: string; signal?: AbortSignal };

function accept(payload: { subject: string }, { idempotencyKey }: SendOptions) {
  if (!inbox.has(idempotencyKey)) inbox.set(idempotencyKey, payload);
  return Promise.resolve({ data: { id: idempotencyKey }, error: null });
}

const refuse = () => Promise.resolve({ data: null, error: { name: 'application_error' } });

let visitor = 0;

function request(body: BodyInit = JSON.stringify(VISITOR)) {
  return new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `192.0.2.${visitor}` },
    body,
    duplex: 'half',
  });
}

async function answer(req: NextRequest = request()) {
  const startedAt = Date.now();
  const response = await answerOnFakeClock(POST(req), digests, startedAt + CLIENT_GIVES_UP_MS);
  const body = (await response?.json()) as { requestId: string; error?: { code: string } };
  return {
    status: response?.status,
    code: body.error?.code,
    ref: body.requestId,
    elapsedMs: Date.now() - startedAt,
  };
}

async function settle(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await realTicks(digests);
  redis.recover();
}

async function storedKeys() {
  const written = redis.callsOf('set').map(({ args }) => String(args[0]));
  const keys = [...new Set(written.filter((key) => key.startsWith('contact:msg:')))];
  const present = await Promise.all(keys.map((key) => redis.exists(key)));
  return keys.filter((_, index) => present[index] === 1);
}

const pendingIds = () => redis.zrange('contact:outbox', 0, -1);

async function runRetry() {
  const outbox = await import('@/features/contact/server/outbox');
  const { retryPendingContacts } = await import('@/features/contact/server/retry');
  const { sendContactMessage } = await import('@/features/contact/server/delivery');
  const { log } = await import('@/lib/log/log');
  return retryPendingContacts(Date.now, {
    requestId: 'cron',
    getPendingIds: outbox.getPendingContactIds,
    getQueuedAt: outbox.getContactQueuedAt,
    getMessage: outbox.getContactMessage,
    getFailures: outbox.getContactFailures,
    recordFailure: outbox.recordContactFailure,
    giveUp: outbox.giveUpContact,
    dropOrphan: outbox.dropOrphanContact,
    removePending: outbox.removePendingContact,
    deliver: sendContactMessage,
    log,
  });
}

beforeEach(async () => {
  visitor += 1;
  vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  inbox.clear();
  send.mockReset();
  send.mockImplementation(accept);
  spyOnLog();
  digests = trackRealDigests();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: START });
  driveAbortTimeoutWithFakeTimers();
  ({ POST } = await import('@/app/api/contact/route'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/contact when the visitor sends the same message again', () => {
  it('keeps one reference for one message and a new one for an edited message', async () => {
    const first = await answer();
    const second = await answer();
    const edited = await answer(
      request(JSON.stringify({ ...VISITOR, message: 'A different contact message.' })),
    );

    expect(first.ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
    expect(second.ref).toBe(first.ref);
    expect(edited.ref).not.toBe(first.ref);
    expect([...inbox.keys()]).toEqual([`contact:${first.ref}`, `contact:${edited.ref}`]);
  });

  it('delivers one email when the queue write lands after its limit', async () => {
    send.mockImplementationOnce(() => {
      redis.delayCommand('eval', LATE_QUEUE_MS);
      return refuse();
    });

    const first = await answer();
    await settle(LATE_QUEUE_MS);
    const second = await answer();
    await runRetry();

    expect(first).toMatchObject({ status: 502, code: 'delivery_unavailable' });
    expect(second.status).toBe(200);
    expect(inbox.size).toBe(1);
    expect(await pendingIds()).toEqual([]);
  });

  it('delivers one email when the provider accepted it but its answer was lost', async () => {
    send.mockImplementationOnce(async (payload, options) => {
      await accept(payload, options);
      return refuse();
    });

    const first = await answer();
    const second = await answer();
    await runRetry();

    expect([first.status, second.status]).toEqual([202, 200]);
    expect(inbox.size).toBe(1);
    expect(await pendingIds()).toEqual([]);
  });

  it('answers a repeat the same way when the machine is slow to hash', async () => {
    digests = trackRealDigests(BUSY_MACHINE_DIGEST_MS);

    const first = await answer();
    const second = await answer();

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.ref).toBe(first.ref);
    expect(inbox.size).toBe(1);
  });

  it('counts the retry window from the latest queued answer', async () => {
    send.mockImplementation(refuse);
    const first = await answer();
    await runRetry();

    await vi.advanceTimersByTimeAsync(PAST_RETRY_WINDOW_MS);
    const late = await answer();
    const counts = await runRetry();

    expect(late).toMatchObject({ status: 202, ref: first.ref });
    expect(counts).toMatchObject({ expired: 0, failed: 1 });
  });
});

describe('POST /api/contact when the save lands after its limit', () => {
  it('queues the message it finds stored when the email fails', async () => {
    redis.delayCommand('set', LATE_SAVE_MS);
    send.mockImplementation(async (_payload, options: SendOptions) =>
      stalledUntilAborted(_payload, options),
    );

    const outcome = await answer();

    expect(outcome).toMatchObject({ status: 202, code: 'queued' });
    expect(await pendingIds()).toEqual([outcome.ref]);
    expect(await storedKeys()).toEqual([`contact:msg:${outcome.ref}`]);
  });

  it('holds one copy of a message however often it is sent', async () => {
    redis.delayCommand('set', LATE_SAVE_MS);
    const first = await answer();
    await settle(LATE_SAVE_MS);
    const second = await answer();

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(await storedKeys()).toEqual([`contact:msg:${first.ref}`]);
    expect(inbox.size).toBe(1);
  });
});
