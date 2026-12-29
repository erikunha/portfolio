import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const LAST_RUN_KEY = 'meta:psi-last-run';
const FAILURES_KEY = (strategy: string) => `meta:psi-consec-failures:${strategy}`;
const FAILURES_BEFORE_ALERT = 2;

async function seedFailureStreak(): Promise<void> {
  for (const strategy of ['desktop', 'mobile']) {
    await redis.set(FAILURES_KEY(strategy), FAILURES_BEFORE_ALERT);
  }
}

const sendMock = vi.fn(
  async (): Promise<{
    data: { id: string } | null;
    error: { message: string; name: string } | null;
  }> => ({
    data: { id: 'email-id' },
    error: null,
  }),
);

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@/features/measured/server/lighthouse-scores', () => ({
  refreshScores: vi.fn(),
}));

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(sendMock));

function makeRequest(): NextRequest {
  return new NextRequest('http://localhost/api/psi-refresh', {
    method: 'GET',
    headers: { authorization: 'Bearer test-cron-secret' },
  });
}

describe('GET /api/psi-refresh', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    logs = (await import('@/tests/support/log')).spyOnLog();
    redis.recover();
    await redis.flushall();
    sendMock.mockResolvedValue({ data: { id: 'email-id' }, error: null });
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
  });

  afterEach(() => {
    logs.restore();
  });

  it('writes meta:psi-last-run to Redis on full success', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const mockRefresh = vi.mocked(refreshScores);
    mockRefresh.mockResolvedValue({
      performance: 95,
      accessibility: 100,
      bestPractices: 95,
      seo: 100,
      fetchedAt: new Date().toISOString(),
    });

    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());

    expect(res.status).toBe(200);
    const writtenValue = await redis.get(LAST_RUN_KEY);
    expect(writtenValue).toEqual(expect.any(String));
    expect(() => new Date(String(writtenValue)).toISOString()).not.toThrow();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('writes meta:psi-last-run but does NOT send a Resend alert on a 1st partial failure', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const mockRefresh = vi.mocked(refreshScores);
    mockRefresh
      .mockResolvedValueOnce({
        performance: 95,
        accessibility: 100,
        bestPractices: 95,
        seo: 100,
        fetchedAt: new Date().toISOString(),
      })
      .mockRejectedValueOnce(new Error('PSI API timeout'));

    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());

    expect(res.status).toBe(500);
    expect(await redis.get(LAST_RUN_KEY)).toEqual(expect.any(String));
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('does NOT write meta:psi-last-run and does NOT alert on a 1st total failure (both strategies fail)', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const mockRefresh = vi.mocked(refreshScores);
    mockRefresh
      .mockRejectedValueOnce(new Error('desktop PSI timeout'))
      .mockRejectedValueOnce(new Error('mobile PSI timeout'));

    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());

    expect(res.status).toBe(500);
    expect(await redis.get(LAST_RUN_KEY)).toBeNull();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('returns 200 and logs error when Redis write throws on success path', async () => {
    redis.failCommand('set', new Error('Redis connection reset'));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockResolvedValue({
      performance: 95,
      accessibility: 100,
      bestPractices: 95,
      seo: 100,
      fetchedAt: new Date().toISOString(),
    });

    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());

    expect(res.status).toBe(200);
    expect(logs.error).toHaveBeenCalledWith(
      'psi-refresh: failed to write meta:psi-last-run; /api/status will report stale',
      expect.objectContaining({ err: expect.any(Error) }),
    );
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('skips alert and logs error when RESEND_API_KEY is not set (3rd consecutive failure)', async () => {
    vi.unstubAllEnvs();
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockRejectedValue(new Error('PSI API timeout'));
    await seedFailureStreak();

    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());

    expect(res.status).toBe(500);
    expect(sendMock).not.toHaveBeenCalled();
    expect(logs.error).toHaveBeenCalledWith('psi-refresh: RESEND_API_KEY not set, skipping alert');
  });

  it('logs API error when resend.emails.send returns { error } (3rd consecutive failure)', async () => {
    sendMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'invalid_api_key', name: 'validation_error' },
    });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockRejectedValue(new Error('PSI timeout'));
    await seedFailureStreak();

    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());

    expect(res.status).toBe(500);
    expect(sendMock).toHaveBeenCalledOnce();
    expect(logs.error).toHaveBeenCalledWith(
      'psi-refresh alert email API error',
      expect.objectContaining({ err: expect.objectContaining({ message: 'invalid_api_key' }) }),
    );
  });

  it('bounds the alert email with an abort signal so a stalled request is cancelled', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockRejectedValue(new Error('PSI timeout'));
    await seedFailureStreak();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');

    const { GET } = await import('@/app/api/psi-refresh/route');
    await GET(makeRequest());

    expect(timeoutSpy).toHaveBeenCalledWith(5_000);
    const options = (sendMock.mock.calls[0] as unknown as [unknown, { signal?: AbortSignal }])[1];
    expect(options.signal).toBeInstanceOf(AbortSignal);
    timeoutSpy.mockRestore();
  });

  it('returns 401 if Authorization header is missing', async () => {
    const { GET } = await import('@/app/api/psi-refresh/route');
    const req = new NextRequest('http://localhost/api/psi-refresh', { method: 'GET' });
    const res = await GET(req);
    expect(res.status).toBe(401);
    expect(await redis.get(LAST_RUN_KEY)).toBeNull();
  });

  it('does NOT email on a single (1st) strategy failure', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockImplementation(async (s) => {
      if (s === 'mobile') throw new Error('PSI API returned 500 for strategy=mobile: x');
      return { performance: 99, accessibility: 100, bestPractices: 95, seo: 100, fetchedAt: 'now' };
    });
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('emails on the 3rd consecutive strategy failure', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockImplementation(async (s) => {
      if (s === 'mobile') throw new Error('PSI API returned 500 for strategy=mobile: x');
      return { performance: 99, accessibility: 100, bestPractices: 95, seo: 100, fetchedAt: 'now' };
    });
    await seedFailureStreak();
    const { GET } = await import('@/app/api/psi-refresh/route');
    await GET(makeRequest());
    expect(sendMock).toHaveBeenCalledTimes(1);
    const call = (sendMock.mock.calls[0] as unknown as [{ text: string }])?.[0];
    expect(call.text).toContain('mobile');
  });

  it('resets (DEL) a strategy counter on its success and does not email', async () => {
    await seedFailureStreak();
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockResolvedValue({
      performance: 99,
      accessibility: 100,
      bestPractices: 95,
      seo: 100,
      fetchedAt: 'now',
    });
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(await redis.exists(FAILURES_KEY('desktop'), FAILURES_KEY('mobile'))).toBe(0);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('still writes meta:psi-last-run and does not throw when the counter pipeline fails', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockImplementation(async (s) => {
      if (s === 'mobile') throw new Error('boom');
      return { performance: 99, accessibility: 100, bestPractices: 95, seo: 100, fetchedAt: 'now' };
    });
    const counterError = new Error('redis down');
    redis.failCommand('incr', counterError);
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    expect(await redis.get(LAST_RUN_KEY)).toEqual(expect.any(String));
    expect(sendMock).not.toHaveBeenCalled();
    const counterFailure = logs.error.mock.calls.find(
      ([message]) =>
        message ===
        'psi-refresh: consecutive-failure counter update failed for a strategy; that strategy skipped this run',
    );
    expect(counterFailure?.[1]).toMatchObject({ strategy: 'mobile' });
    expect(counterFailure?.[1]?.err).toBe(counterError);
  });

  it('a Redis error on the first strategy does NOT skip the second strategy (per-strategy try/catch)', async () => {
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(refreshScores).mockImplementation(async (s) => {
      if (s === 'mobile') throw new Error('PSI API returned 500 for strategy=mobile: x');
      return { performance: 99, accessibility: 100, bestPractices: 95, seo: 100, fetchedAt: 'now' };
    });
    redis.failCommand('del', new Error('redis blip on desktop del'));
    await seedFailureStreak();
    const { GET } = await import('@/app/api/psi-refresh/route');
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const call = (sendMock.mock.calls[0] as unknown as [{ text: string }])?.[0];
    expect(call.text).toContain('mobile');
  });
});
