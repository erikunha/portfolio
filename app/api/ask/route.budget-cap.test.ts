// @vitest-environment node

import type { MockLanguageModelV4 } from 'ai/test';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASK_RESERVED_INPUT_TOKENS,
  askReservationCost,
} from '@/features/ask/server/input-reservation';
import { ASK_BUDGET_UNITS_PER_USD, askBudgetCost } from '@/features/ask/server/usage';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const rateLimitMock = vi.hoisted(() => vi.fn(async () => ({ success: true })));
const upstream = vi.hoisted(() => ({ current: undefined as unknown as MockLanguageModelV4 }));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4: Model } = await import('ai/test');
  return {
    ASK_MODEL: new Model({ doStream: async (options) => upstream.current.doStream(options) }),
  };
});
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = rateLimitMock;
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const monthKey = () => `ask:spend:${new Date().toISOString().slice(0, 7)}`;
const dayKey = () => `ask:spend:day:${new Date().toISOString().slice(0, 10)}`;

describe('budget reservation pattern', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
    rateLimitMock.mockReset().mockResolvedValue({ success: true });
    upstream.current = streamingModel([
      ...textChunks('Erik builds web applications.'),
      finishWith('stop', 'stop', { inputTokens: 120, outputTokens: 80 }),
    ]);
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  const INPUT_RESERVATION = ASK_RESERVED_INPUT_TOKENS;
  const RESERVATION = askReservationCost(512);
  const MONTHLY_CAPACITY = 3 * ASK_BUDGET_UNITS_PER_USD;
  const DAILY_CAPACITY = MONTHLY_CAPACITY / 20;
  const costOf = (input: number, output: number) =>
    askBudgetCost({
      billedInputTokens: input,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: output,
    });
  const askAboutErik = () =>
    new NextRequest('https://www.erikunha.dev/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What does Erik build?' }),
    });

  it('reserves at least the whole system prompt and a full question at 3 chars per token', async () => {
    const { SYSTEM_TEXT } = await import('@/features/ask/server/system-prompt');
    const { ASK_MAX_QUESTION_CHARS } = await import('@/features/ask/wire/limits');
    expect(INPUT_RESERVATION).toBeGreaterThanOrEqual(
      Math.ceil((SYSTEM_TEXT.length + ASK_MAX_QUESTION_CHARS) / 3),
    );
  });

  it('rejects the reservation when Redis throws', async () => {
    redis.failWith(new Error('Redis unavailable'));
    const { reserveBudget } = await import('@/features/ask/server/budget');
    const result = await reserveBudget(512);
    expect(result).toMatchObject({ allowed: false, reserved: 0, reason: 'store' });
  });

  it('answers unavailable, not "paused for this month", without starting the model on Redis failure', async () => {
    rateLimitMock.mockRejectedValueOnce(new Error('Redis unavailable'));
    redis.failWith(new Error('Redis unavailable'));
    const { POST } = await import('@/app/api/ask/route');
    const response = await POST(askAboutErik());
    expect(response.status).toBe(503);
    expect(
      await response.json(),
      'a store outage told the visitor the budget was spent for the month',
    ).toEqual({
      error: 'temporarily unavailable: email erikhenriquealvescunha@gmail.com directly',
    });
    expect(upstream.current.doStreamCalls).toHaveLength(0);
  });

  it('still streams an answer when rate limiting throws but the budget can be reserved', async () => {
    rateLimitMock.mockRejectedValueOnce(new Error('Rate limiter unavailable'));
    const { POST } = await import('@/app/api/ask/route');
    const response = await POST(askAboutErik());
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Erik builds web applications.');
    expect(await redis.exists(monthKey(), dayKey())).toBe(2);
    expect(upstream.current.doStreamCalls).toHaveLength(1);
  });

  it('reserves the worst-case cost of the input reservation and maxOutputTokens upfront and allows within cap', async () => {
    const { reserveBudget } = await import('@/features/ask/server/budget');
    const result = await reserveBudget(512);
    expect(result.allowed).toBe(true);
    expect(result.reserved).toBe(RESERVATION);
    expect(await redis.get(monthKey())).toBe(RESERVATION);
  });

  it('rejects and refunds the reservation when it would cross the monthly dollar cap', async () => {
    const nearlySpentMonth = MONTHLY_CAPACITY - RESERVATION + 1;
    await redis.set(monthKey(), nearlySpentMonth);
    const { reserveBudget } = await import('@/features/ask/server/budget');
    const result = await reserveBudget(512);
    expect(result.allowed).toBe(false);
    expect(result.reserved).toBe(0);
    expect(await redis.get(monthKey())).toBe(nearlySpentMonth);
  });

  it('settleBudget refunds (reserved - actual) when actual is less than reserved', async () => {
    const { reserveBudget, settleBudget } = await import('@/features/ask/server/budget');
    const result = await reserveBudget(512);
    const { reserved, budgetKey } = result;
    await settleBudget({ reserved, billedInputTokens: 120, outputTokens: 80, budgetKey });
    expect(await redis.get(monthKey())).toBe(costOf(120, 80));
  });

  it('settleBudget charges the overage when actual usage exceeds the reservation', async () => {
    const { settleBudget } = await import('@/features/ask/server/budget');
    const reserved = RESERVATION;
    await redis.set(monthKey(), reserved);
    await settleBudget({
      reserved,
      billedInputTokens: INPUT_RESERVATION * 2,
      outputTokens: 600,
      budgetKey: monthKey(),
    });
    expect(await redis.get(monthKey())).toBe(costOf(INPUT_RESERVATION * 2, 600));
  });

  it('settleBudget leaves the counter alone when actual equals the reservation', async () => {
    const { settleBudget } = await import('@/features/ask/server/budget');
    const exact = costOf(600, 400);
    await redis.set(monthKey(), exact);
    await settleBudget({
      reserved: exact,
      billedInputTokens: 600,
      outputTokens: 400,
      budgetKey: monthKey(),
    });
    expect(await redis.get(monthKey())).toBe(exact);
  });

  it('settleBudget skips when there is no positive reservation', async () => {
    const { settleBudget } = await import('@/features/ask/server/budget');
    await redis.set(monthKey(), 777);
    await settleBudget({
      reserved: 0,
      billedInputTokens: 100,
      outputTokens: 200,
      budgetKey: monthKey(),
    });
    expect(await redis.get(monthKey())).toBe(777);
  });

  it('rejects and refunds both reservations when the daily slice would be crossed', async () => {
    const nearlySpentDay = DAILY_CAPACITY - RESERVATION + 1;
    await redis.set(dayKey(), nearlySpentDay);
    const { reserveBudget } = await import('@/features/ask/server/budget');
    const result = await reserveBudget(512);
    expect(result.allowed).toBe(false);
    expect(result.reserved).toBe(0);
    expect(await redis.get(monthKey())).toBe(0);
    expect(await redis.get(dayKey())).toBe(nearlySpentDay);
  });

  it('settleBudget refunds the daily key as well as the monthly one', async () => {
    const { reserveBudget, settleBudget } = await import('@/features/ask/server/budget');
    const { reserved, budgetKey, dailyKey } = await reserveBudget(512);
    await settleBudget({ reserved, billedInputTokens: 120, outputTokens: 80, budgetKey, dailyKey });
    expect(await redis.get(monthKey())).toBe(costOf(120, 80));
    expect(await redis.get(dayKey())).toBe(costOf(120, 80));
  });
});
