import { createHash } from 'node:crypto';
import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBudgetKey } from '@/features/ask/server/budget';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { LEAK_MARKERS } from '@/features/ask/server/output-guard';
import { ASK_STALL_LIMIT_MS } from '@/features/ask/server/stream-answer';
import {
  failsBeforeFirstChunk,
  finishWith,
  stallsAfter,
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
const PARTIAL = 'Erik builds ';
const PAST_USAGE_DEADLINE_MS = 2_000;
const partialChunks = () => textChunks(PARTIAL).slice(0, -1);
const failsAfterText = () =>
  streamingModel([...partialChunks(), { type: 'error', error: new Error('gateway down') }]);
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

async function askAndRead() {
  const { POST } = await import('@/app/api/ask/route');
  const req = askRequest({ question: QUESTION });
  const key = await lockKey(req);
  const res = await POST(req);
  return { POST, key, res };
}

async function askAndLeave(readsFirst: boolean) {
  const asked = await askAndRead();
  const reader = asked.res.body?.getReader();
  if (!reader) throw new Error('No response body');
  if (readsFirst) {
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain('Erik');
  }
  await reader.cancel();
  return asked;
}

describe('/api/ask identical-question lock', () => {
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
    expect(
      redis.calls
        .filter(({ args }) => args[0] === key || (Array.isArray(args[1]) && args[1][0] === key))
        .map(({ command }) => command),
    ).toEqual(['set', 'eval']);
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

  it('releases the lock after a partial answer that failed', async () => {
    upstream.current = failsAfterText();
    const { POST, key, res } = await askAndRead();
    expect(await readBody(res)).toContain('Erik');

    await registeredTask();

    expect(await redis.exists(key)).toBe(0);
    upstream.current = failsAfterText();
    const repeat = await POST(askRequest({ question: QUESTION }));
    expect(repeat.status).toBe(200);
    await readBody(repeat);
  });

  it('accepts the same question again while the exchange is still being stored', async () => {
    upstream.current = failsAfterText();
    const { POST, key, res } = await askAndRead();
    await readBody(res);
    const stored = Promise.withResolvers<void>();
    const set = redis.set.bind(redis);
    vi.spyOn(redis, 'set').mockImplementation(async (...args) => {
      if (String(args[0]).startsWith('ask:log:')) await stored.promise;
      return set(...args);
    });

    const settled = registeredTask();

    await vi.waitFor(async () => expect(await redis.exists(key)).toBe(0));
    upstream.current = failsAfterText();
    const repeat = await POST(askRequest({ question: QUESTION }));
    expect(repeat.status).toBe(200);
    await readBody(repeat);
    stored.resolve();
    await settled;
  });

  it('releases the lock after the 12s watchdog cut a partial answer', async () => {
    vi.useFakeTimers({ now: NOW });
    upstream.current = stallsAfter(partialChunks());
    const { key, res } = await askAndRead();
    const body = readBody(res);
    await vi.advanceTimersByTimeAsync(ASK_STALL_LIMIT_MS);
    expect(await body).toContain('Erik');

    const settled = registeredTask();
    await vi.advanceTimersByTimeAsync(PAST_USAGE_DEADLINE_MS);
    await settled;

    expect(await redis.exists(key)).toBe(0);
  });

  it('releases the lock after the total deadline cut a partial answer', async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    upstream.current = stallsAfter(partialChunks());
    const { key, res } = await askAndRead();
    const reader = res.body?.getReader();
    if (!reader) throw new Error('No response body');
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain('Erik');
    deadline.abort(new DOMException('deadline', 'TimeoutError'));
    while (!(await reader.read()).done);

    await registeredTask();

    expect(logs.info.mock.calls.find((call) => call[0] === 'ask completed')?.[1]).toMatchObject({
      status: 'errored',
    });
    expect(await redis.exists(key)).toBe(0);
  });

  it.each([
    { sent: 'text', readsFirst: true, chunks: partialChunks },
    { sent: 'no text', readsFirst: false, chunks: () => [] },
  ])(
    'releases the lock when the client disconnects, with and without text ($sent)',
    async ({ readsFirst, chunks }) => {
      upstream.current = stallsAfter(chunks());
      const { key } = await askAndLeave(readsFirst);
      expect(await redis.exists(key)).toBe(1);

      await registeredTask();

      expect(logs.info.mock.calls.find((call) => call[0] === 'ask completed')?.[1]).toMatchObject({
        status: 'aborted',
      });
      expect(await redis.exists(key)).toBe(0);
    },
  );

  it.each([
    { ending: 'a refusal', finish: 'content-filter', status: 'refused' },
    { ending: 'a truncated answer', finish: 'length', status: 'completed' },
  ] as const)('keeps the lock for $ending', async ({ finish, status }) => {
    upstream.current = streamingModel([...textChunks(ANSWER), finishWith(finish)]);
    const { key, res } = await askAndRead();
    await readBody(res);

    await registeredTask();

    expect(logs.info.mock.calls.find((call) => call[0] === 'ask completed')?.[1]).toMatchObject({
      status,
    });
    expect(await redis.exists(key)).toBe(1);
  });

  it('keeps the lock when the output guard withheld the answer', async () => {
    upstream.current = streamingModel([
      ...textChunks(PARTIAL, LEAK_MARKERS[0] ?? ''),
      finishWith('stop'),
    ]);
    const { key, res } = await askAndRead();
    expect(await readBody(res)).toContain('output guard: leak');

    await registeredTask();

    expect(await redis.exists(key)).toBe(1);
  });
});
