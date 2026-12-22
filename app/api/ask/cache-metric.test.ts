import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askBudgetCost } from '@/features/ask/server/usage';
import { type StreamPart, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const upstream = vi.hoisted(() => ({ current: undefined as unknown as MockLanguageModelV4 }));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  return {
    ASK_MODEL: new MockLanguageModelV4({
      doStream: async (options) => upstream.current.doStream(options),
    }),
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

const MONTH_KEY_PATTERN = /^ask:spend:\d{4}-\d{2}$/;
let logs: LogSpy;

function usageFinish(usage: {
  inputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  outputTokens: number;
}): StreamPart {
  return {
    type: 'finish',
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: {
        total: usage.inputTokens + usage.cacheReadInputTokens + usage.cacheCreationInputTokens,
        noCache: usage.inputTokens,
        cacheRead: usage.cacheReadInputTokens,
        cacheWrite: usage.cacheCreationInputTokens,
      },
      outputTokens: { total: usage.outputTokens, text: usage.outputTokens, reasoning: 0 },
    },
  } as StreamPart;
}

function armUpstream(opts: {
  inputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  outputTokens: number;
  text: string;
}): void {
  upstream.current = streamingModel([...textChunks(opts.text), usageFinish(opts)]);
}

async function monthSpend(): Promise<number> {
  const month = new Date().toISOString().slice(0, 7);
  const key = `ask:spend:${month}`;
  expect(key).toMatch(MONTH_KEY_PATTERN);
  return Number(await redis.get(key));
}

async function askOnce(question = 'What is your stack?') {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(askRequest({ question }));
  const body = await readBody(res);
  return { res, body };
}

function completedMeta() {
  const completed = logs.info.mock.calls.find((call) => call[0] === 'ask completed');
  return completed?.[1] as Record<string, unknown> | undefined;
}

describe('/api/ask: cache-hit accounting (STANDARDS.md Ch.7)', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('folds cache-read tokens into totalBilledInput on a warm cache', async () => {
    armUpstream({
      inputTokens: 200,
      cacheReadInputTokens: 1500,
      cacheCreationInputTokens: 0,
      outputTokens: 80,
      text: 'Angular, React, Next.js, TypeScript.',
    });

    const { res, body } = await askOnce();
    expect(res.status).toBe(200);
    expect(body).toContain('Angular');

    const expectedCost = askBudgetCost({
      billedInputTokens: 200 + 1500 + 0,
      cacheReadTokens: 1500,
      cacheWriteTokens: 0,
      outputTokens: 80,
    });
    await vi.waitFor(async () => expect(await monthSpend()).toBe(expectedCost));

    const requestId = res.headers.get('X-Request-Id') ?? '';
    const day = new Date().toISOString().slice(0, 10);
    const persisted = (await redis.get(`ask:log:${day}:${requestId}`)) as {
      inputTokens: number;
      outputTokens: number;
      status: string;
    };
    expect(persisted.inputTokens).toBe(1700);
    expect(persisted.outputTokens).toBe(80);
    expect(persisted.status).toBe('completed');
  });

  it('produces a non-zero cacheHitRate when the upstream reports cache reads', async () => {
    armUpstream({
      inputTokens: 200,
      cacheReadInputTokens: 1500,
      cacheCreationInputTokens: 0,
      outputTokens: 80,
      text: 'cached answer',
    });

    await askOnce();

    await vi.waitFor(() => expect(completedMeta()).toBeDefined());
    const meta = completedMeta() as { cacheHitRate: number; cacheReadTokens: number };
    expect(meta.cacheHitRate).toBeGreaterThan(0);
    expect(meta.cacheHitRate).toBeCloseTo(1500 / 1700, 5);
    expect(meta.cacheReadTokens).toBe(1500);
  });

  it('counts cache-creation tokens (cold cache write) into totalBilledInput', async () => {
    armUpstream({
      inputTokens: 200,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 1500,
      outputTokens: 60,
      text: 'cold answer',
    });

    await askOnce();

    const expectedCost = askBudgetCost({
      billedInputTokens: 200 + 0 + 1500,
      cacheReadTokens: 0,
      cacheWriteTokens: 1500,
      outputTokens: 60,
    });
    await vi.waitFor(async () => expect(await monthSpend()).toBe(expectedCost));
    const meta = completedMeta() as { cacheHitRate: number; cacheWriteTokens: number };
    expect(meta.cacheHitRate).toBe(0);
    expect(meta.cacheWriteTokens).toBe(1500);
  });

  it('reports a zero cacheHitRate when no cache tokens are present', async () => {
    armUpstream({
      inputTokens: 1700,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      outputTokens: 50,
      text: 'uncached answer',
    });

    await askOnce();

    const expectedCost = askBudgetCost({
      billedInputTokens: 1700,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 50,
    });
    await vi.waitFor(async () => expect(await monthSpend()).toBe(expectedCost));
    expect((completedMeta() as { cacheHitRate: number }).cacheHitRate).toBe(0);
  });

  it('still refunds and reads zero cache when usage reports a total with no cache split', async () => {
    upstream.current = streamingModel([
      ...textChunks('answer with no cache breakdown'),
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: {
            total: 300,
            noCache: undefined,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 40, text: 40, reasoning: 0 },
        },
      } as StreamPart,
    ]);

    await askOnce();

    const expectedCost = askBudgetCost({
      billedInputTokens: 300,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 40,
    });
    await vi.waitFor(async () => expect(await monthSpend()).toBe(expectedCost));
    const meta = completedMeta() as {
      usageResolved: boolean;
      inputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
    };
    expect(meta.usageResolved).toBe(true);
    expect(meta.inputTokens).toBe(300);
    expect(meta.cacheReadTokens).toBe(0);
    expect(meta.cacheWriteTokens).toBe(0);
  });
});
