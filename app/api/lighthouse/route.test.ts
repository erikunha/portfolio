import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogSpy } from '@/tests/support/log';

const cachedScores = {
  performance: 97,
  accessibility: 100,
  bestPractices: 95,
  seo: 100,
  fetchedAt: '2026-01-01T00:00:00.000Z',
};

vi.mock('@/features/measured/server/lighthouse-scores', () => ({
  getScores: vi.fn(),
  LIGHTHOUSE_FALLBACK: {
    performance: 0,
    accessibility: 0,
    bestPractices: 0,
    seo: 0,
    fetchedAt: '-',
  },
  LIGHTHOUSE_TTL_S: 86400,
}));

const limitMock = vi.fn();

vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getLighthouseLimit: vi.fn(() => ({ limit: limitMock })),
  }),
);

const request = () =>
  new NextRequest('http://localhost/api/lighthouse', {
    headers: { 'x-forwarded-for': '203.0.113.7' },
  });

describe('GET /api/lighthouse', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.resetModules();
    logs = (await import('@/tests/support/log')).spyOnLog();
    limitMock.mockReset();
    limitMock.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
  });

  it('returns scores JSON with public cache-control header on success', async () => {
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(getScores).mockResolvedValueOnce(cachedScores);

    const { GET } = await import('@/app/api/lighthouse/route');
    const req = request();
    const res = await GET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.performance).toBe(97);
    expect(body.fetchedAt).toBe('2026-01-01T00:00:00.000Z');

    const cc = res.headers.get('Cache-Control');
    expect(cc).toContain('public');
    expect(cc).toContain('max-age=86400');
  });

  it('returns fallback with no-store when getScores returns fallback', async () => {
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    vi.mocked(getScores).mockResolvedValueOnce(LIGHTHOUSE_FALLBACK);

    const { GET } = await import('@/app/api/lighthouse/route');
    const req = request();
    const res = await GET(req);

    const body = await res.json();
    expect(body.fetchedAt).toBe('-');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns fallback with no-store when getScores throws', async () => {
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(getScores).mockRejectedValueOnce(new Error('PSI timeout'));

    const { GET } = await import('@/app/api/lighthouse/route');
    const req = request();
    const res = await GET(req);

    const body = await res.json();
    expect(body.fetchedAt).toBe('-');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 429 without reading scores once the client is over the limit', async () => {
    limitMock.mockResolvedValueOnce({ success: false });
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');

    const { GET } = await import('@/app/api/lighthouse/route');
    const res = await GET(request());

    expect(res.status).toBe(429);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(getScores).not.toHaveBeenCalled();
  });

  it('still serves scores when the limiter is unavailable', async () => {
    limitMock.mockRejectedValueOnce(new Error('Upstash down'));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    vi.mocked(getScores).mockResolvedValueOnce(cachedScores);

    const { GET } = await import('@/app/api/lighthouse/route');
    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(logs.warn).toHaveBeenCalledWith(
      'lighthouse rate-limit unavailable, allowing request',
      expect.objectContaining({ err: expect.any(Error) }),
    );
  });
});
