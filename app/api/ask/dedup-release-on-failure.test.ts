import { createHash } from 'node:crypto';
import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBudgetKey } from '@/features/ask/server/budget';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import {
  failsBeforeFirstChunk,
  finishWith,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const QUESTION = 'Who is Erik?';
const ANSWER = 'Erik builds things.';
const NOW = new Date('2026-11-07T10:00:00Z');
const afterMock = vi.hoisted(() => vi.fn<(task: () => Promise<void>) => void>());
const upstream = vi.hoisted(() => ({
  current: undefined as unknown as
    | MockLanguageModelV4
    | { specificationVersion: string; provider: string; modelId: string },
}));

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
vi.mock('@/features/ask/server/model', () => ({
  get ASK_MODEL() {
    return upstream.current;
  },
}));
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

async function lockKey(req: Request): Promise<string> {
  const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
  const digest = createHash('sha256').update(QUESTION).digest('hex').slice(0, 16);
  return `ask:dedup:${await clientRateLimitKey(req)}:${digest}`;
}

async function registeredTask(): Promise<void> {
  expect(afterMock).toHaveBeenCalledOnce();
  const [task] = afterMock.mock.calls[0] ?? [];
  if (!task) throw new Error('No after() callback registered');
  await task();
}

describe('/api/ask identical-question lock when the answer never starts', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    afterMock.mockClear();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('releases the lock when the model fails before the first chunk', async () => {
    upstream.current = failsBeforeFirstChunk(new Error('gateway down'));
    const { POST } = await import('@/app/api/ask/route');
    const req = askRequest({ question: QUESTION });
    const key = await lockKey(req);
    await readBody(await POST(req));
    expect(await redis.exists(key)).toBe(1);

    await registeredTask();

    expect(
      await redis.exists(key),
      'the visitor saw an error, so asking the same question again must not be refused as a duplicate for 60 seconds',
    ).toBe(0);
  });

  it('releases the lock when the stream cannot start at all', async () => {
    upstream.current = { specificationVersion: 'v1', provider: 'test', modelId: 'unsupported' };
    const { POST } = await import('@/app/api/ask/route');
    const req = askRequest({ question: QUESTION });
    const key = await lockKey(req);
    const res = await POST(req);

    expect(res.status).toBe(500);
    expect(redis.calls.filter(({ args }) => args[0] === key).map(({ command }) => command)).toEqual(
      ['set', 'del'],
    );
    expect(await redis.exists(key)).toBe(0);
    expect(afterMock).not.toHaveBeenCalled();
  });

  it('keeps the lock once an answer was delivered', async () => {
    upstream.current = streamingModel([
      ...textChunks(ANSWER),
      finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 4 }),
    ]);
    const { POST } = await import('@/app/api/ask/route');
    const req = askRequest({ question: QUESTION });
    const key = await lockKey(req);
    const body = await readBody(await POST(req));

    expect(body).toContain(ANSWER);
    expect(await redis.exists(key)).toBe(1);
    await registeredTask();
    expect(Number(await redis.get(getBudgetKey()))).toBeLessThan(
      askReservationCost(ASK_MAX_OUTPUT_TOKENS),
    );
    expect(await redis.exists(key)).toBe(1);
  });
});
