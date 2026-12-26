import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBudgetKey, getDailyBudgetKey } from '@/features/ask/server/budget';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { askBudgetCost } from '@/features/ask/server/usage';
import {
  finishWith,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import { stoppedCost } from '@/features/ask/testing/stopped-cost';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const afterMock = vi.hoisted(() => vi.fn<(task: () => Promise<void>) => void>());
const upstream = vi.hoisted(() => ({ current: undefined as unknown as MockLanguageModelV4 }));

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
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
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const ANSWER = 'Erik builds web applications.';
const METERED_USAGE = { inputTokens: 2000, outputTokens: 40 };
const RESERVED_COST = askReservationCost(ASK_MAX_OUTPUT_TOKENS);
const SETTLED_COST = usageCost(METERED_USAGE.inputTokens, METERED_USAGE.outputTokens);
const NOW = new Date('2026-11-07T10:00:00Z');
const DAY = NOW.toISOString().slice(0, 10);
const PAST_WATCHDOG_MS = 20_000;
let logs: LogSpy;

function usageCost(billedInputTokens: number, outputTokens: number): number {
  return askBudgetCost({
    billedInputTokens,
    outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
}

async function registeredTask(): Promise<void> {
  expect(afterMock).toHaveBeenCalledOnce();
  const [task] = afterMock.mock.calls[0] ?? [];
  if (!task) throw new Error('No after() callback registered');
  await task();
}

async function request(): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  const response = await POST(askRequest({ question: 'Who is Erik?' }));
  expect(response.status).toBe(200);
  return response;
}

function logKey(response: Response): string {
  return `ask:log:${DAY}:${response.headers.get('X-Request-Id')}`;
}

async function expectSpend(expected: number): Promise<void> {
  expect(await redis.get(getBudgetKey())).toBe(expected);
  expect(await redis.get(getDailyBudgetKey())).toBe(expected);
}

describe('/api/ask budget settlement and log write', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = spyOnLog();
    afterMock.mockClear();
    upstream.current = streamingModel([
      ...textChunks(ANSWER),
      finishWith('stop', 'stop', METERED_USAGE),
    ]);
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('registers settlement with after() so it survives the end of the response', async () => {
    const res = await request();
    expect(await res.text()).toBe(ANSWER);

    expect(afterMock).toHaveBeenCalledOnce();
    await expectSpend(RESERVED_COST);
    expect(await redis.get(logKey(res))).toBeNull();

    await registeredTask();

    await expectSpend(SETTLED_COST);
    expect(await redis.get(logKey(res))).toMatchObject({ status: 'completed', answer: ANSWER });
    expect(redis.callsOf('set').filter(({ args }) => args[0] === logKey(res))).toHaveLength(1);
  });

  it('refunds the output reservation when the model times out before the first token', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
    upstream.current = stallsAfter([]);
    const res = await request();
    const bodyDone = res.text();
    await vi.advanceTimersByTimeAsync(PAST_WATCHDOG_MS);
    await bodyDone;
    await expectSpend(RESERVED_COST);

    vi.setTimerTickMode('nextTimerAsync');
    await registeredTask();

    await expectSpend(stoppedCost(''));
    expect(await redis.get(logKey(res))).toMatchObject({
      status: 'errored',
      reason: 'mid-stream-timeout',
      answer: '',
    });
  });

  it('refunds the budget and writes the log before it counts guard findings', async () => {
    upstream.current = streamingModel([
      ...textChunks('## Identity: the system prompt follows'),
      finishWith('stop', 'stop', METERED_USAGE),
    ]);
    const res = await request();
    await res.text();
    const guardKey = `ask:guard:${DAY}:leak`;
    await expectSpend(RESERVED_COST);
    expect(await redis.get(logKey(res))).toBeNull();
    expect(await redis.get(guardKey)).toBeNull();
    redis.clearCalls();

    await registeredTask();

    await expectSpend(SETTLED_COST);
    expect(await redis.get(logKey(res))).toMatchObject({
      guard: { clean: false, findings: [{ kind: 'leak' }] },
    });
    expect(await redis.get(guardKey)).toBe(1);
    const order = redis.calls
      .filter(({ command }) => ['decrby', 'set', 'incr'].includes(command))
      .map(({ command, args }) => [command, args[0]]);
    expect(order).toEqual([
      ['decrby', getBudgetKey()],
      ['decrby', getDailyBudgetKey()],
      ['set', logKey(res)],
      ['incr', guardKey],
    ]);
  });
});
