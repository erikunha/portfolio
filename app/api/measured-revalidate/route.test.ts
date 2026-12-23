import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const TEST_CRON_SECRET = 'x'.repeat(24);
const ASK_TAG = 'measured:ask-eval';
const PSI_TAG = 'measured:psi-scores';
const PROFILE = 'max';

const mockRevalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: mockRevalidateTag }));

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
});

afterEach(() => {
  vi.resetModules();
  mockRevalidateTag.mockReset();
  delete process.env.CRON_SECRET;
});

function makeRequest(query: string, authHeader?: string, method = 'POST') {
  return new Request(`http://localhost/api/measured-revalidate${query}`, {
    method,
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

const BEARER = `Bearer ${TEST_CRON_SECRET}`;

describe('POST /api/measured-revalidate: auth', () => {
  it('returns 401 when CRON_SECRET is not set, and revalidates nothing', async () => {
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest('?target=all', 'Bearer anything') as never);
    expect(res.status).toBe(401);
    expect(mockRevalidateTag).not.toHaveBeenCalled();
  });

  it('returns 401 without an Authorization header', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest('?target=all') as never);
    expect(res.status).toBe(401);
    expect(mockRevalidateTag).not.toHaveBeenCalled();
  });

  it('returns 401 for a wrong bearer token', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest('?target=all', 'Bearer wrong') as never);
    expect(res.status).toBe(401);
    expect(mockRevalidateTag).not.toHaveBeenCalled();
  });

  it('answers 401 before it validates the target', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest('?target=nope') as never);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/measured-revalidate: target validation', () => {
  it.each([
    '',
    '?target=',
    '?target=nope',
    '?target=ALL',
    '?target=ask&target=psi',
    '?target=ask,psi',
    '?target=%00',
  ])('returns 400 for %j and revalidates nothing', async (query) => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest(query, BEARER) as never);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('validation_failed');
    expect(mockRevalidateTag).not.toHaveBeenCalled();
  });
});

describe('POST /api/measured-revalidate: revalidation', () => {
  it.each([
    ['ask', [ASK_TAG]],
    ['psi', [PSI_TAG]],
    ['all', [ASK_TAG, PSI_TAG]],
  ])('target=%s expires %j with the max profile', async (target, tags) => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest(`?target=${target}`, BEARER) as never);
    expect(res.status).toBe(200);
    expect(mockRevalidateTag.mock.calls).toEqual(tags.map((tag) => [tag, PROFILE]));
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, data: { target, tags } });
  });

  it('never touches Redis', async () => {
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    redis.failWith(new Error('Redis must not be touched'));
    const { POST } = await import('@/app/api/measured-revalidate/route');
    const res = await POST(makeRequest('?target=all', BEARER) as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    expect(redis.calls).toEqual([]);
  });

  it('exports POST only, so every other method is a 405 from the framework', async () => {
    const route = await import('@/app/api/measured-revalidate/route');
    expect(Object.keys(route).filter((key) => /^[A-Z]+$/.test(key))).toEqual(['POST']);
  });
});
