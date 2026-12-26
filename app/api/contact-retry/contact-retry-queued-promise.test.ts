import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const START = Date.parse('2026-12-12T12:00:00.000Z');
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const RETRY_WINDOW_MS = 24 * MS_PER_HOUR;
const RUN_GAP_AT_MOST_MS = 12 * MS_PER_HOUR + 59 * MS_PER_MINUTE;
const CRON_SECRET = 'x'.repeat(24);
const OUTBOX_KEY = 'contact:outbox';
const MESSAGE_PREFIX = 'contact:msg:';
const RUNS_UNTIL_EXHAUSTED = 3;

const VISITOR = {
  name: 'Visitor',
  email: 'visitor@example.com',
  message: 'A private contact message.',
};

const send = vi.fn();
const inbox: string[] = [];
let contactPost: (req: NextRequest) => Promise<Response>;
let retryGet: (req: NextRequest) => Promise<Response>;
let countGiveUps: () => Promise<number>;
let visitor = 0;

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const resendAccepts = () =>
  send.mockImplementation(async (_payload: unknown, options: { idempotencyKey: string }) => {
    inbox.push(options.idempotencyKey);
    return { data: { id: 'accepted' }, error: null };
  });

const resendRefuses = () =>
  send.mockResolvedValue({ data: null, error: { name: 'application_error' } });

async function submit(): Promise<number> {
  visitor += 1;
  const response = await contactPost(
    new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `192.0.2.${visitor}` },
      body: JSON.stringify(VISITOR),
    }),
  );
  return response.status;
}

async function runJob(at: number): Promise<void> {
  vi.setSystemTime(at);
  await retryGet(
    new NextRequest('http://localhost/api/contact-retry', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
}

async function failUntilExhausted(): Promise<void> {
  for (let run = 1; run <= RUNS_UNTIL_EXHAUSTED; run++) await runJob(START + run * MS_PER_HOUR);
}

function whileTheJobReadsTheMessage(step: () => Promise<void>): void {
  const read = redis.get.bind(redis);
  let done = false;
  vi.spyOn(redis, 'get').mockImplementation(async (key: string) => {
    const value = await read(key);
    if (done || !key.startsWith(MESSAGE_PREFIX)) return value;
    done = true;
    await step();
    return value;
  });
}

const pending = () => redis.zrange(OUTBOX_KEY, 0, -1);

beforeEach(async () => {
  vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('CRON_SECRET', CRON_SECRET);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  ({ POST: contactPost } = await import('@/app/api/contact/route'));
  ({ GET: retryGet } = await import('@/app/api/contact-retry/route'));
  ({ countContactGiveUps: countGiveUps } = await import('@/features/contact/server/outbox'));
  redis.recover();
  await redis.flushall();
  spyOnLog();
  inbox.length = 0;
  vi.useFakeTimers({ toFake: ['Date'], now: START });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('every queued answer is followed by a real attempt to send', () => {
  it.each([
    ['the moment after the repeat', 1],
    ['as late as the schedule allows', RUN_GAP_AT_MOST_MS],
    ['days late because runs were missed', 3 * RETRY_WINDOW_MS],
  ])(
    'sends a repeat queued at the end of the window when the job runs %s',
    async (_when, gapMs) => {
      resendRefuses();
      expect(await submit()).toBe(202);
      const repeatAt = START + RETRY_WINDOW_MS - 1;
      vi.setSystemTime(repeatAt);
      expect(await submit()).toBe(202);

      resendAccepts();
      await runJob(repeatAt + gapMs);

      expect(inbox).toHaveLength(1);
    },
  );

  it('sends a queued message once even when the first job run comes days late', async () => {
    resendRefuses();
    expect(await submit()).toBe(202);

    resendAccepts();
    await runJob(START + 3 * RETRY_WINDOW_MS);

    expect(inbox).toHaveLength(1);
  });

  it('keeps a repeat that arrives while the job is giving the message up', async () => {
    resendRefuses();
    expect(await submit()).toBe(202);
    await failUntilExhausted();

    whileTheJobReadsTheMessage(async () => {
      expect(await submit()).toBe(202);
    });
    await runJob(START + (RUNS_UNTIL_EXHAUSTED + 1) * MS_PER_HOUR);
    resendAccepts();
    await runJob(START + (RUNS_UNTIL_EXHAUSTED + 2) * MS_PER_HOUR);

    expect(inbox).toHaveLength(1);
  });

  it('keeps a repeat that arrives while the job is dropping an entry with no record', async () => {
    resendRefuses();
    expect(await submit()).toBe(202);
    const [msgId] = (await pending()) as string[];
    await redis.del(`${MESSAGE_PREFIX}${msgId}`);

    whileTheJobReadsTheMessage(async () => {
      expect(await submit()).toBe(202);
    });
    await runJob(START + MS_PER_HOUR);
    resendAccepts();
    await runJob(START + 2 * MS_PER_HOUR);

    expect(inbox).toHaveLength(1);
  });
});

describe('a repeat that is delivered settles what the job was still doing', () => {
  it('clears the pending entry', async () => {
    resendRefuses();
    expect(await submit()).toBe(202);

    resendAccepts();
    expect(await submit()).toBe(200);

    expect(await pending()).toEqual([]);
  });

  it('clears the give up count, so nobody looks for a message that arrived', async () => {
    resendRefuses();
    expect(await submit()).toBe(202);
    await failUntilExhausted();
    await runJob(START + (RUNS_UNTIL_EXHAUSTED + 1) * MS_PER_HOUR);
    expect(await countGiveUps()).toBe(1);

    resendAccepts();
    expect(await submit()).toBe(200);

    expect(await countGiveUps()).toBe(0);
    expect(await pending()).toEqual([]);
  });
});
