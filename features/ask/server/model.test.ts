import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_MODEL } from '@/features/ask/server/model';
import { finishWith, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const gatewayFetch = vi.fn<typeof fetch>();

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));

function makeRequest(): Request {
  return askRequest({ question: 'Who is Erik?' }, { headers: { 'x-forwarded-for': '127.0.0.1' } });
}

function gatewayResponse(): Response {
  const parts = [
    ...textChunks('ok'),
    finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 1 }),
  ];
  return new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

beforeEach(async () => {
  vi.resetModules();
  for (const key of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'RESEND_API_KEY',
    'PSI_API_KEY',
    'CRON_SECRET',
    'DEPLOY_SALT',
  ]) {
    vi.stubEnv(key, '');
  }
  vi.stubEnv('ASK_ENABLED', 'true');
  vi.stubEnv('AI_GATEWAY_API_KEY', 'fake-gateway-key');
  redis.recover();
  await redis.flushall();
  gatewayFetch.mockReset();
  gatewayFetch.mockRejectedValue(new Error('Unexpected fetch in model test'));
  gatewayFetch.mockResolvedValueOnce(gatewayResponse());
  vi.stubGlobal('fetch', gatewayFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('ASK_MODEL: single source of truth', () => {
  it('is the exact model string POST /api/ask hands to streamText', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await readBody(res)).toBe('ok');
    expect(gatewayFetch).toHaveBeenCalledOnce();
    const [url, options] = gatewayFetch.mock.calls[0] ?? [];
    expect(url).toBe('https://ai-gateway.vercel.sh/v4/ai/language-model');
    expect(new Headers(options?.headers).get('ai-language-model-id')).toBe(ASK_MODEL);
  });

  it('exposes a non-empty provider/model string', () => {
    expect(ASK_MODEL).toMatch(/^[a-z0-9-]+\/[a-z0-9.-]+$/);
  });

  it('follows ASK_MODEL, so no second copy of the model string can drift from it', async () => {
    const sentinel = 'sentinel-provider/sentinel-model';
    vi.doMock('@/features/ask/server/model', () => ({ ASK_MODEL: sentinel }));
    try {
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(200);
      expect(await readBody(res)).toBe('ok');
      expect(gatewayFetch).toHaveBeenCalledOnce();
      const [url, options] = gatewayFetch.mock.calls[0] ?? [];
      expect(url).toBe('https://ai-gateway.vercel.sh/v4/ai/language-model');
      expect(
        new Headers(options?.headers).get('ai-language-model-id'),
        'a model string written into the stream module would still equal the real ASK_MODEL; a stand-in value exposes it',
      ).toBe(sentinel);
    } finally {
      vi.doUnmock('@/features/ask/server/model');
    }
  });
});
