import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askBudgetCost } from '@/features/ask/server/usage';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const ANSWER = 'Erik builds web applications.';
const SALT_KEY = 'meta:deploy-salt';
const USAGE = { inputTokens: 2000, outputTokens: 40 };
const SETTLED_COST = askBudgetCost({
  billedInputTokens: USAGE.inputTokens,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: USAGE.outputTokens,
});

let logs: LogSpy;

describe('/api/ask pseudonymisation outage', () => {
  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEPLOY_SALT', '');
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    redis.recover();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('keeps answering, logs the outage, stores one row and settles the spend when the IP hash cannot be derived', async () => {
    const model = streamingModel([...textChunks(ANSWER), finishWith('stop', 'stop', USAGE)]);
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', {
      specificationVersion: 'v4',
      languageModel: () => model,
    });
    redis.failCommand('get', new Error('salt store down'));

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));
    const body = await readBody(res);
    redis.recover();

    expect(res.status).toBe(200);
    expect(body).toBe(ANSWER);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(redis.callsOf('get').map(({ args }) => args[0])).toContain(SALT_KEY);
    const requestId = res.headers.get('X-Request-Id') ?? '';
    expect(logs.error).toHaveBeenCalledWith('ask ip hash unavailable, continuing unhashed', {
      requestId,
      error: expect.anything(),
    });

    const day = new Date().toISOString().slice(0, 10);
    const rowKey = `ask:log:${day}:${requestId}`;
    await vi.waitFor(async () =>
      expect(await redis.get(rowKey)).toMatchObject({ requestId, status: 'completed' }),
    );
    const rowsWritten = redis
      .callsOf('set')
      .map(({ args }) => String(args[0]))
      .filter((key) => key.startsWith('ask:log:'));
    expect(rowsWritten).toEqual([rowKey]);
    expect(await redis.get(`ask:spend:${day.slice(0, 7)}`)).toBe(SETTLED_COST);
    expect(await redis.get(`ask:spend:day:${day}`)).toBe(SETTLED_COST);
  });
});
