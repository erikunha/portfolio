import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const QUESTION = 'Who is Erik?';
const model = vi.hoisted(() => ({
  mode: 'fail-before-text' as 'fail-before-text' | 'ok' | 'throws',
}));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4, simulateReadableStream } = await import('ai/test');
  return {
    ASK_MODEL: new MockLanguageModelV4({
      doStream: async () => {
        if (model.mode === 'fail-before-text') throw new Error('gateway down');
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start', id: 't' },
              { type: 'text-delta', id: 't', delta: 'Erik builds things.' },
              { type: 'text-end', id: 't' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: {
                  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 4, text: 4, reasoning: 0 },
                },
              },
            ],
          }),
        };
      },
    }),
  };
});
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    streamText: (...args: Parameters<typeof actual.streamText>) => {
      if (model.mode === 'throws') throw new Error('invalid model configuration');
      return actual.streamText(...args);
    },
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

async function lockHeld(req: Request): Promise<number> {
  const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
  const digest = createHash('sha256').update(QUESTION).digest('hex').slice(0, 16);
  return redis.exists(`ask:dedup:${await clientRateLimitKey(req)}:${digest}`);
}

describe('/api/ask identical-question lock when the answer never starts', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('releases the lock when the model fails before the first chunk', async () => {
    model.mode = 'fail-before-text';
    const { POST } = await import('@/app/api/ask/route');
    await readBody(await POST(askRequest({ question: QUESTION })));

    await vi.waitFor(async () =>
      expect(
        await lockHeld(askRequest({ question: QUESTION })),
        'the visitor saw an error, so asking the same question again must not be refused as a duplicate for 60 seconds',
      ).toBe(0),
    );
  });

  it('releases the lock when the stream cannot start at all', async () => {
    model.mode = 'throws';
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: QUESTION }));

    expect(res.status).toBe(500);
    await vi.waitFor(async () =>
      expect(await lockHeld(askRequest({ question: QUESTION }))).toBe(0),
    );
  });

  it('keeps the lock once an answer was delivered', async () => {
    model.mode = 'ok';
    const { POST } = await import('@/app/api/ask/route');
    const body = await readBody(await POST(askRequest({ question: QUESTION })));

    expect(body).toContain('Erik builds things.');
    const month = new Date().toISOString().slice(0, 7);
    await vi.waitFor(async () =>
      expect(Number(await redis.get(`ask:spend:${month}`))).toBeLessThan(
        askReservationCost(ASK_MAX_OUTPUT_TOKENS),
      ),
    );
    expect(await lockHeld(askRequest({ question: QUESTION }))).toBe(1);
  });
});
