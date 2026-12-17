import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drain, streamTextResult } from '@/__tests__/helpers/modules';
import { ASK_MODEL } from '@/features/ask/server/model';

const mockStreamText = vi.fn();

vi.mock('ai', () => ({ streamText: mockStreamText }));

vi.mock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '127.0.0.1') }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule(),
);
vi.mock('@/features/ask/server/budget', async () =>
  (await import('@/features/ask/testing/ask-route')).budgetModule({
    reserveBudget: vi.fn(async () => ({
      allowed: true,
      reserved: 1512,
      pct: 0,
      budgetKey: 'ask:tokens:test',
    })),
  }),
);
vi.mock('@/features/ask/server/dedup', () => ({
  checkIdenticalQuestion: vi.fn(async () => ({ allowed: true })),
}));
vi.mock('@/features/ask/server/interaction-log', () => ({
  persistAskInteraction: vi.fn(async () => undefined),
}));
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: vi.fn(async () => 'hashed-ip-test') }));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

function makeRequest(question = 'Who is Erik?'): NextRequest {
  return new NextRequest('http://localhost/api/ask', {
    method: 'POST',
    body: JSON.stringify({ question }),
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vi.resetModules();
  mockStreamText.mockReset().mockReturnValue(streamTextResult());
  for (const key of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'AI_GATEWAY_API_KEY',
    'RESEND_API_KEY',
    'PSI_API_KEY',
    'CRON_SECRET',
    'DEPLOY_SALT',
  ]) {
    vi.stubEnv(key, '');
  }
  vi.stubEnv('ASK_ENABLED', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('ASK_MODEL: single source of truth', () => {
  it('is the exact model string POST /api/ask hands to streamText', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(mockStreamText).toHaveBeenCalledOnce();
    const arg = mockStreamText.mock.calls[0]?.[0] as { model: string };
    expect(arg.model).toBe(ASK_MODEL);
    await drain(res);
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
      const arg = mockStreamText.mock.calls[0]?.[0] as { model: string };
      expect(
        arg.model,
        'a model string written into the stream module would still equal the real ASK_MODEL; a stand-in value exposes it',
      ).toBe(sentinel);
      await drain(res);
    } finally {
      vi.doUnmock('@/features/ask/server/model');
    }
  });
});
