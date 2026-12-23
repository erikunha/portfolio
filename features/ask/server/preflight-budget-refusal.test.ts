import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const afterMock = vi.hoisted(() => vi.fn<(task: () => Promise<void>) => void>());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const QUESTION = 'What does Erik build?';
const NOW = new Date('2026-11-07T10:00:00Z');
const EXHAUSTED_SPEND = 1_000_000_000_000;
const MONTH = 'ask:spend:2026-11';
const DAY = 'ask:spend:day:2026-11-07';
const EXHAUSTED = 'ask:refused:2026-11-07:budget-exhausted';
const STORE_UNAVAILABLE = 'ask:refused:2026-11-07:budget-store-unavailable';

function request(locale = 'en'): Request {
  return new Request('http://localhost/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-real-ip': '127.0.0.1' },
    body: JSON.stringify({ question: QUESTION, locale }),
  });
}

async function exhaust(reason: 'month' | 'day' | 'store') {
  if (reason === 'month') await redis.set(MONTH, EXHAUSTED_SPEND);
  if (reason === 'day') await redis.set(DAY, EXHAUSTED_SPEND);
  if (reason === 'store') redis.failCommand('incrby', new Error('Redis budget write unavailable'));
}

async function refused(locale = 'en') {
  const { preflightAsk } = await import('@/features/ask/server/preflight');
  const result = await preflightAsk(request(locale));
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('expected a refusal');
  for (const [task] of afterMock.mock.calls) await task();
  return {
    status: result.response.status,
    body: (await result.response.json()) as { error: string },
  };
}

describe('preflight when the budget reservation is refused', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    redis.recover();
    await redis.flushall();
    afterMock.mockClear();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('tells the visitor the month is paused when the monthly cap is crossed', async () => {
    await exhaust('month');
    const { status, body } = await refused();
    expect(status).toBe(503);
    expect(body.error).toBe(askErrors.en.budget);
    expect(await redis.get(EXHAUSTED)).toBe(1);
  });

  it.each([
    ['en', askErrors.en.budgetDaily],
    ['pt', askErrors.pt.budgetDaily],
  ])(
    'tells the visitor the day is used up when only the daily slice is crossed (%s)',
    async (locale, message) => {
      await exhaust('day');
      const { status, body } = await refused(locale);
      expect(status).toBe(503);
      expect(
        body.error,
        'a daily limit read as "paused this month" sends visitors away for weeks',
      ).toBe(message);
      expect(await redis.get(EXHAUSTED)).toBe(1);
    },
  );

  it('answers unavailable and counts its own refusal when the budget store is down', async () => {
    await exhaust('store');
    const { status, body } = await refused();
    expect(status).toBe(503);
    expect(body.error).toBe(askErrors.en.unavailable);
    expect(await redis.get(STORE_UNAVAILABLE)).toBe(1);
    expect(
      await redis.get(EXHAUSTED),
      'an outage counted as an exhausted budget hides the outage behind the spend counter',
    ).toBeNull();
  });

  it.each(['month', 'day', 'store'] as const)(
    'releases the identical-question lock after a %s refusal so a retry is not turned away',
    async (reason) => {
      await exhaust(reason);
      await refused();
      redis.recover();
      await redis.del(MONTH, DAY);
      const { preflightAsk } = await import('@/features/ask/server/preflight');
      expect(await preflightAsk(request())).toMatchObject({ ok: true });
    },
  );

  it('keeps the lock when the request is granted a reservation', async () => {
    const { preflightAsk } = await import('@/features/ask/server/preflight');
    const result = await preflightAsk(request());
    expect(result.ok).toBe(true);
    const retry = await preflightAsk(request());
    expect(retry.ok).toBe(false);
    if (retry.ok) throw new Error('expected a duplicate refusal');
    expect(retry.response.status).toBe(429);
    expect(await retry.response.json()).toEqual({ error: askErrors.en.duplicate });
  });
});
