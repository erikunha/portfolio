import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { finishWith, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const gatewayFetch = vi.fn<typeof fetch>();

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
function gatewayResponse(reason: 'stop' | 'content-filter'): Response {
  const parts = [
    ...textChunks('partial'),
    finishWith(reason, reason, { inputTokens: 10, outputTokens: 1 }),
  ];
  return new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

let logs: LogSpy;

beforeEach(async () => {
  vi.stubEnv('ASK_ENABLED', 'true');
  vi.stubEnv('AI_GATEWAY_API_KEY', 'fake-gateway-key');
  redis.recover();
  await redis.flushall();
  logs = spyOnLog();
  gatewayFetch.mockReset();
  gatewayFetch.mockRejectedValue(new Error('Unexpected fetch in Haiku test'));
  vi.stubGlobal('fetch', gatewayFetch);
});

afterEach(() => {
  logs.restore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function request(reason: 'stop' | 'content-filter' = 'stop') {
  gatewayFetch.mockResolvedValueOnce(gatewayResponse(reason));
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(askRequest({ question: 'Who is Erik?' }));
  expect(res.status).toBe(200);
  const body = await readBody(res);
  expect(gatewayFetch).toHaveBeenCalledOnce();
  const payload = JSON.parse(String(gatewayFetch.mock.calls[0]?.[1]?.body)) as {
    providerOptions?: { anthropic?: Record<string, unknown>; gateway?: unknown };
  };
  return { body, payload };
}

describe('/api/ask request shape for Haiku 5.5', () => {
  it('sends no sampling parameter, because Haiku 5.5 rejects a non-default temperature, top_p or top_k with a 400', async () => {
    const { payload: arg } = await request();
    expect(arg).not.toHaveProperty('temperature');
    expect(arg).not.toHaveProperty('topP');
    expect(arg).not.toHaveProperty('topK');
  });

  it('lets the gateway use Anthropic alone, the one company the privacy page names', async () => {
    const { payload: arg } = await request();
    expect(arg.providerOptions?.gateway).toEqual({ only: ['anthropic'] });
  });

  it('turns thinking off, so no thinking token competes with the answer for the output cap', async () => {
    const { payload: arg } = await request();
    expect(arg.providerOptions?.anthropic?.thinking).toEqual({ type: 'disabled' });
  });

  it('carries no sampling parameter in the Anthropic provider options either', async () => {
    const { payload: arg } = await request();
    const anthropic = arg.providerOptions?.anthropic ?? {};
    expect(anthropic).not.toHaveProperty('temperature');
    expect(anthropic).not.toHaveProperty('topP');
    expect(anthropic).not.toHaveProperty('topK');
    expect(anthropic).not.toHaveProperty('top_p');
    expect(anthropic).not.toHaveProperty('top_k');
  });

  it('ends a refused answer with the refusal line instead of a silent cut or the interrupted line', async () => {
    const { body } = await request('content-filter');
    const { REFUSAL_PREFIX } = await import('@/lib/http/stream-protocol');
    expect(body).toContain(`${REFUSAL_PREFIX}${askErrors.en.refused}`);
    expect(body).not.toContain(askErrors.en.interrupted);
  });
});
