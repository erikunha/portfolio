import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { streamTextResult } from '@/__tests__/helpers/modules';
import { askRequest } from '@/features/ask/testing/ask-route';

const mockStreamText = vi.fn();
const rateLimitMock = vi.fn(async () => ({ success: true }));
const reserveBudgetMock = vi.fn(async () => ({
  allowed: true,
  reserved: 1512,
  pct: 0,
  budgetKey: 'ask:tokens:test',
}));
const persistMock = vi.fn(async () => undefined);

vi.mock('ai', () => ({
  streamText: mockStreamText,
}));

vi.mock('@/lib/server/client-ip', async () =>
  (await import('@/features/ask/testing/ask-route')).clientIpModule(),
);
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getAskLimit: vi.fn(() => ({ limit: rateLimitMock })),
  }),
);
vi.mock('@/features/ask/server/budget', async () =>
  (await import('@/features/ask/testing/ask-route')).budgetModule({
    reserveBudget: reserveBudgetMock,
  }),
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

function makeRequest(question = 'Who is Erik?'): NextRequest {
  return askRequest({ question });
}

beforeEach(() => {
  vi.resetModules();
  mockStreamText.mockReset();
  rateLimitMock.mockReset().mockResolvedValue({ success: true });
  reserveBudgetMock
    .mockReset()
    .mockResolvedValue({ allowed: true, reserved: 1512, pct: 0, budgetKey: 'ask:tokens:test' });
  persistMock.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const OFF_KEYWORDS = ['false', '0', 'off', 'no', 'disabled'];

describe('/api/ask kill switch: behavioral (PR 7, replaces source-grep)', () => {
  for (const keyword of OFF_KEYWORDS) {
    it(`rejects with 503 + email-fallback message when ASK_ENABLED='${keyword}'`, async () => {
      vi.stubEnv('ASK_ENABLED', keyword);
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      const body = (await res.json()) as { error: string };
      expect(body.error.toLowerCase()).toContain('email erikhenriquealvescunha@gmail.com');
      expect(rateLimitMock).not.toHaveBeenCalled();
      expect(reserveBudgetMock).not.toHaveBeenCalled();
      expect(mockStreamText).not.toHaveBeenCalled();
      expect(persistMock).not.toHaveBeenCalled();
    });
  }

  for (const keyword of OFF_KEYWORDS) {
    it(`also rejects when ASK_ENABLED='${keyword.toUpperCase()}' (case-insensitive)`, async () => {
      vi.stubEnv('ASK_ENABLED', keyword.toUpperCase());
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      expect(rateLimitMock).not.toHaveBeenCalled();
    });
  }

  for (const keyword of OFF_KEYWORDS) {
    it(`also rejects when ASK_ENABLED=' ${keyword} ' (trimmed)`, async () => {
      vi.stubEnv('ASK_ENABLED', `  ${keyword}  `);
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      expect(rateLimitMock).not.toHaveBeenCalled();
    });
  }

  it("passes the request through when ASK_ENABLED='true'", async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    mockStreamText.mockReturnValue(streamTextResult());
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(rateLimitMock).toHaveBeenCalledOnce();
    expect(reserveBudgetMock).toHaveBeenCalledOnce();
    expect(mockStreamText).toHaveBeenCalledOnce();

    const reader = res.body?.getReader();
    if (reader) {
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    }
  });

  it('also passes when ASK_ENABLED is unset (treated as on)', async () => {
    vi.stubEnv('ASK_ENABLED', '');
    mockStreamText.mockReturnValue(streamTextResult());
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);

    const reader = res.body?.getReader();
    if (reader) {
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    }
  });

  it('rejects with 503 and one warning on a value that is neither on nor off', async () => {
    const { log } = await import('@/lib/log/log');
    for (const value of ['maybe', 'flase', 'yes', 'enabled']) {
      vi.stubEnv('ASK_ENABLED', value);
      vi.mocked(log.warn).mockClear();
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(rateLimitMock).not.toHaveBeenCalled();
      expect(reserveBudgetMock).not.toHaveBeenCalled();
      expect(mockStreamText).not.toHaveBeenCalled();
    }
  });
});
