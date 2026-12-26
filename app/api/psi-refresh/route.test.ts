import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const TEST_CRON_SECRET = 'x'.repeat(24);

const mockRefreshScores = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@/features/measured/server/lighthouse-scores', () => ({
  refreshScores: mockRefreshScores,
}));

let logs: LogSpy;

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const mockSendEmail = vi.fn(async () => ({ data: { id: 'x' }, error: null }));
vi.mock('resend', async () =>
  (await import('@/__tests__/helpers/modules')).resendModule(mockSendEmail),
);

beforeEach(async () => {
  vi.resetModules();
  logs = (await import('@/tests/support/log')).spyOnLog();
  redis.recover();
  await redis.flushall();
});

afterEach(() => {
  logs.restore();
  mockRefreshScores.mockReset();
  mockSendEmail.mockReset().mockResolvedValue({ data: { id: 'x' }, error: null });
  delete process.env.CRON_SECRET;
  delete process.env.RESEND_API_KEY;
});

function makeRequest(authHeader?: string) {
  return new Request('http://localhost/api/psi-refresh', {
    method: 'GET',
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

const DESKTOP_SCORES = {
  performance: 99,
  accessibility: 100,
  bestPractices: 95,
  seo: 100,
  fetchedAt: '2026-05-29T03:00:00.000Z',
};
const MOBILE_SCORES = {
  performance: 90,
  accessibility: 100,
  bestPractices: 95,
  seo: 100,
  fetchedAt: '2026-05-29T03:00:01.000Z',
};

describe('GET /api/psi-refresh: auth', () => {
  it('returns 401 when CRON_SECRET is not set', async () => {
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest('Bearer anything') as never);
    expect(res.status).toBe(401);
  });

  it('returns 401 when Authorization header is missing', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest() as never);
    expect(res.status).toBe(401);
  });

  it('returns 401 when Bearer token does not match CRON_SECRET', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest('Bearer wrong') as never);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/psi-refresh: success', () => {
  it('returns 200 with desktop and mobile scores when both succeed', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    mockRefreshScores.mockResolvedValueOnce(DESKTOP_SCORES).mockResolvedValueOnce(MOBILE_SCORES);
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, requestId: res.headers.get('X-Request-Id') });
    expect(body.data.desktop).toEqual(DESKTOP_SCORES);
    expect(body.data.mobile).toEqual(MOBILE_SCORES);
    expect(typeof body.data.durationMs).toBe('number');
  });

  it('calls refreshScores for both desktop and mobile', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    mockRefreshScores.mockResolvedValue(DESKTOP_SCORES);
    const { GET } = await import('@/app/api/psi-refresh/route');
    await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(mockRefreshScores).toHaveBeenCalledWith('desktop');
    expect(mockRefreshScores).toHaveBeenCalledWith('mobile');
  });

  it('returns 500 naming the failed strategy while the other succeeds', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    process.env.RESEND_API_KEY = 're_test';
    mockRefreshScores
      .mockResolvedValueOnce(DESKTOP_SCORES)
      .mockRejectedValueOnce(new Error('mobile PSI failed'));
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      ok: false,
      requestId: res.headers.get('X-Request-Id'),
      error: {
        code: 'refresh_failed',
        message: 'psi refresh failed',
        issues: [{ path: ['mobile'], code: 'refresh_failed' }],
      },
    });
  });

  it('returns 500 when both strategies fail', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    process.env.RESEND_API_KEY = 're_test';
    mockRefreshScores
      .mockRejectedValueOnce(new Error('desktop PSI failed'))
      .mockRejectedValueOnce(new Error('mobile PSI failed'));
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.issues).toEqual([
      { path: ['desktop'], code: 'refresh_failed' },
      { path: ['mobile'], code: 'refresh_failed' },
    ]);
  });

  it('logs an error when a strategy fails', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    process.env.RESEND_API_KEY = 're_test';
    mockRefreshScores
      .mockResolvedValueOnce(DESKTOP_SCORES)
      .mockRejectedValueOnce(new Error('mobile PSI failed'));
    const { GET } = await import('@/app/api/psi-refresh/route');
    await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(logs.error).toHaveBeenCalledWith(
      'psi-refresh failed',
      expect.objectContaining({ errors: expect.stringContaining('mobile PSI failed') }),
    );
  });

  it('logs the reasons and the completion under the request id of the answer', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    process.env.RESEND_API_KEY = 're_test';
    mockRefreshScores
      .mockResolvedValueOnce(DESKTOP_SCORES)
      .mockRejectedValueOnce(new Error('mobile PSI failed'));
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    const { requestId } = await res.json();
    expect(requestId).toEqual(expect.any(String));
    expect(logs.error).toHaveBeenCalledWith(
      'psi-refresh failed',
      expect.objectContaining({ requestId }),
    );
    expect(logs.info).toHaveBeenCalledWith(
      'psi-refresh completed',
      expect.objectContaining({ requestId }),
    );
  });

  it('logs completion with durationMs', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    mockRefreshScores.mockResolvedValue(DESKTOP_SCORES);
    const { GET } = await import('@/app/api/psi-refresh/route');
    await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(logs.info).toHaveBeenCalledWith(
      'psi-refresh completed',
      expect.objectContaining({ durationMs: expect.any(Number) }),
    );
  });

  it('logs an error when desktop strategy fails', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    process.env.RESEND_API_KEY = 're_test';
    mockRefreshScores
      .mockRejectedValueOnce(new Error('desktop PSI failed'))
      .mockResolvedValueOnce(MOBILE_SCORES);
    const { GET } = await import('@/app/api/psi-refresh/route');
    await GET(makeRequest(`Bearer ${TEST_CRON_SECRET}`) as never);
    expect(logs.error).toHaveBeenCalledWith(
      'psi-refresh failed',
      expect.objectContaining({ errors: expect.stringContaining('desktop PSI failed') }),
    );
  });
});

describe('GET /api/psi-refresh: function config', () => {
  it('sets maxDuration high enough for the parallel PSI audits to complete', async () => {
    const route = await import('@/app/api/psi-refresh/route');
    expect(route.maxDuration).toBeGreaterThanOrEqual(60);
  });
});
