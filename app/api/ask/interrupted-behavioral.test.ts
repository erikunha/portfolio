import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { SITE_LOCALE } from '@/content/site-locale';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';

const persistMock = vi.fn(async (_interaction: { status: string; answer: string }) => undefined);
const upstream = vi.hoisted(() => ({
  partialAnswer: 'Erik works at Raylu, remote, and the last receipt is ONBO',
  finishReason: 'interrupted' as 'interrupted' | 'stop',
}));

vi.mock('@/features/ask/server/model', async () => {
  const { finishWith, streamingModel, textChunks } = await import(
    '@/features/ask/testing/ask-model'
  );
  return {
    ASK_MODEL: streamingModel(() => [
      ...textChunks(upstream.partialAnswer),
      finishWith(upstream.finishReason, upstream.finishReason, {
        inputTokens: 10,
        outputTokens: 8,
      }),
    ]),
  };
});

vi.mock('@/lib/server/client-ip', async () =>
  (await import('@/features/ask/testing/ask-route')).clientIpModule(),
);
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule(),
);
vi.mock('@/features/ask/server/budget', async () =>
  (await import('@/features/ask/testing/ask-route')).budgetModule(),
);
vi.mock('@/features/ask/server/dedup', async () =>
  (await import('@/features/ask/testing/ask-route')).dedupModule(),
);
vi.mock('@/features/ask/server/interaction-log', async () =>
  (await import('@/features/ask/testing/ask-route')).askLogModule(persistMock),
);
vi.mock('@/lib/server/ip-hash', async () =>
  (await import('@/features/ask/testing/ask-route')).ipHashModule(),
);
vi.mock('@/lib/log/log', async () =>
  (await import('@/features/ask/testing/ask-route')).logModule(),
);

describe('/api/ask when the provider reports the stream as interrupted', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    persistMock.mockClear();
  });

  it('tells the visitor the answer was interrupted and records the run as errored', async () => {
    upstream.finishReason = 'interrupted';
    const { POST } = await import('@/app/api/ask/route');
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');
    const body = await readBody(await POST(askRequest({ question: 'Who is Erik?' })));

    expect(body).toBe(
      `${upstream.partialAnswer}${STREAM_ERR_SENTINEL}${askErrors[SITE_LOCALE.en].interrupted}`,
    );
    await vi.waitFor(() => expect(persistMock).toHaveBeenCalledOnce());
    expect(
      persistMock.mock.calls[0]?.[0].status,
      'a stream cut mid-answer is not a completed interaction',
    ).toBe('errored');
  });

  it('leaves a stream that finished with a stop reason completed', async () => {
    upstream.finishReason = 'stop';
    const { POST } = await import('@/app/api/ask/route');
    const body = await readBody(await POST(askRequest({ question: 'Who is Erik?' })));

    expect(body).toBe(upstream.partialAnswer);
    await vi.waitFor(() => expect(persistMock).toHaveBeenCalledOnce());
    expect(persistMock.mock.calls[0]?.[0].status).toBe('completed');
  });
});
