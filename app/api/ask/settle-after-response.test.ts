import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ASK_RESERVED_INPUT_TOKENS } from '@/features/ask/server/input-reservation';
import { askRequest } from '@/features/ask/testing/ask-route';

const afterMock = vi.hoisted(() => vi.fn());
const streamTextMock = vi.hoisted(() => vi.fn());
const settleBudgetMock = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
const persistMock = vi.hoisted(() => vi.fn(async (_row: { status: string }) => undefined));
const guardCountMock = vi.hoisted(() => vi.fn(async (_kind: string) => undefined));

const registeredTask = (): Promise<void> => {
  const [task] = afterMock.mock.calls[0] as [() => Promise<void>];
  return task();
};

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
vi.mock('ai', () => ({ streamText: streamTextMock }));
vi.mock('@/lib/redis/redis', () => ({ hasRedisCredentials: vi.fn(() => true) }));
vi.mock('@/lib/server/client-ip', async () =>
  (await import('@/features/ask/testing/ask-route')).clientIpModule(),
);
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule(),
);
vi.mock('@/features/ask/server/budget', async () =>
  (await import('@/features/ask/testing/ask-route')).budgetModule({
    reserveBudget: vi.fn(async () => ({
      allowed: true,
      reserved: 2712,
      pct: 0,
      budgetKey: 'ask:tokens:test',
      dailyKey: 'ask:tokens:day:test',
    })),
    settleBudget: settleBudgetMock,
  }),
);
vi.mock('@/features/ask/server/dedup', async () =>
  (await import('@/features/ask/testing/ask-route')).dedupModule(),
);
vi.mock('@/features/ask/server/interaction-log', async () =>
  (await import('@/features/ask/testing/ask-route')).askLogModule(persistMock),
);
vi.mock('@/features/ask/server/guard-count', () => ({ countAskGuardFinding: guardCountMock }));
vi.mock('@/lib/server/ip-hash', async () =>
  (await import('@/features/ask/testing/ask-route')).ipHashModule(),
);
vi.mock('@/lib/log/log', async () =>
  (await import('@/features/ask/testing/ask-route')).logModule(),
);

function request(): NextRequest {
  return askRequest({ question: 'Who is Erik?' });
}

async function waitForAfterRegistration(): Promise<void> {
  await vi.waitFor(() => expect(afterMock).toHaveBeenCalled());
}

describe('/api/ask budget settlement and log write', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.resetModules();
    afterMock.mockReset();
    streamTextMock.mockReset();
    settleBudgetMock.mockClear();
    persistMock.mockClear();
    guardCountMock.mockClear();
    streamTextMock.mockReturnValue({
      textStream: (async function* () {
        yield 'Erik builds web applications.';
      })(),
      usage: Promise.resolve({ inputTokens: 2000, outputTokens: 40, inputTokenDetails: {} }),
      finishReason: Promise.resolve('stop'),
    });
  });

  it('registers settlement with after() so it survives the end of the response', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(request());
    await res.text();
    await waitForAfterRegistration();

    expect(afterMock).toHaveBeenCalledOnce();
    expect(
      settleBudgetMock,
      'work started after the stream closes is cut off when the platform ends the invocation with the response',
    ).not.toHaveBeenCalled();

    await registeredTask();

    expect(settleBudgetMock).toHaveBeenCalledWith({
      reserved: 2712,
      billedInputTokens: 2000,
      outputTokens: 40,
      budgetKey: 'ask:tokens:test',
      dailyKey: 'ask:tokens:day:test',
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    expect(persistMock).toHaveBeenCalledOnce();
    expect(persistMock.mock.calls[0]?.[0].status).toBe('completed');
  });

  it('refunds the output reservation when the model times out before the first token', async () => {
    streamTextMock.mockReturnValue({
      textStream: (async function* () {
        yield* [];
      })(),
      usage: Promise.reject(new Error('aborted by timeout')),
      finishReason: Promise.resolve('stop'),
    });
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(request());
    await res.text();
    await waitForAfterRegistration();
    await registeredTask();

    expect(settleBudgetMock).toHaveBeenCalledWith({
      reserved: 2712,
      billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
      outputTokens: 0,
      budgetKey: 'ask:tokens:test',
      dailyKey: 'ask:tokens:day:test',
    });
  });

  it('refunds the budget and writes the log before it counts guard findings', async () => {
    const order: string[] = [];
    settleBudgetMock.mockImplementation(async () => {
      order.push('settle');
    });
    persistMock.mockImplementation(async () => {
      order.push('persist');
    });
    guardCountMock.mockImplementation(async () => {
      order.push('count');
    });
    streamTextMock.mockReturnValue({
      textStream: (async function* () {
        yield '## Identity: the system prompt follows';
      })(),
      usage: Promise.resolve({ inputTokens: 2000, outputTokens: 40, inputTokenDetails: {} }),
      finishReason: Promise.resolve('stop'),
    });
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(request());
    await res.text();
    await waitForAfterRegistration();
    await registeredTask();

    expect(guardCountMock).toHaveBeenCalledWith('leak');
    expect(
      order,
      'the platform can end the invocation while an after() task runs; money first, then the log, then the counters',
    ).toEqual(['settle', 'persist', 'count']);
  });
});
