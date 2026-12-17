import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

type StreamOptions = { onError: (event: { error: unknown }) => void };

function failingUpstream(textBeforeFailure: string[]) {
  return (options: StreamOptions) => ({
    textStream: (async function* () {
      yield* textBeforeFailure;
      options.onError({ error: new Error('upstream dropped') });
    })(),
    usage: Promise.reject(new Error('no usage after upstream error')),
    finishReason: Promise.resolve(undefined),
  });
}

async function settleRequest(): Promise<void> {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(request());
  await res.text();
  await waitForAfterRegistration();
  await registeredTask();
}

describe('/api/ask settlement when the upstream fails and usage is lost', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.resetModules();
    afterMock.mockReset();
    streamTextMock.mockReset();
    settleBudgetMock.mockClear();
    persistMock.mockClear();
    guardCountMock.mockClear();
  });

  it('keeps the reservation when answer text was already sent', async () => {
    streamTextMock.mockImplementation(failingUpstream(['Erik builds web applications.']));

    await settleRequest();

    expect(
      settleBudgetMock,
      'tokens were generated and streamed, so refunding the whole reservation would let a failing upstream serve answers for free',
    ).not.toHaveBeenCalled();
    expect(persistMock.mock.calls[0]?.[0].status).toBe('errored');
  });

  it('refunds the whole reservation when the upstream failed before any answer text', async () => {
    streamTextMock.mockImplementation(failingUpstream([]));

    await settleRequest();

    expect(settleBudgetMock).toHaveBeenCalledOnce();
    expect(settleBudgetMock).toHaveBeenCalledWith({
      reserved: 2712,
      billedInputTokens: 0,
      outputTokens: 0,
      budgetKey: 'ask:tokens:test',
      dailyKey: 'ask:tokens:day:test',
    });
  });
});
