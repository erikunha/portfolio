// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getMcpLimit } from '@/lib/rate-limit/rate-limit';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const REQUESTS_PER_MINUTE = 60;
const LIMITED_CLIENT = '203.0.113.9';

const GET_PROFILE_CALL = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'get_profile', arguments: {} },
});

function call(ip = '203.0.113.10'): Request {
  return new Request('https://www.erikunha.dev/api/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'x-forwarded-for': ip,
    },
    body: GET_PROFILE_CALL,
  });
}

describe('/api/mcp rate limit', () => {
  beforeEach(async () => {
    spyOnLog();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-13T12:00:00Z'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('limits get_profile, which never reaches the ask limiter', async () => {
    const limit = vi.spyOn(getMcpLimit(), 'limit');
    const { POST } = await import('@/app/api/mcp/route');
    for (let i = 0; i < REQUESTS_PER_MINUTE; i += 1) {
      const accepted = await POST(call(LIMITED_CLIENT));
      expect(accepted.status).toBe(200);
      await accepted.text();
    }
    const res = await POST(call(LIMITED_CLIENT));

    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    expect(limit).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f]{16}$/));
    expect(limit).not.toHaveBeenCalledWith('203.0.113.9');
  });

  it('serves the tool while the caller is under the limit', async () => {
    const { POST } = await import('@/app/api/mcp/route');
    const res = await POST(call());

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('erikunha');
  });

  it('fails open when the limiter is unavailable', async () => {
    vi.spyOn(getMcpLimit(), 'limit').mockRejectedValueOnce(new Error('redis down'));
    const { POST } = await import('@/app/api/mcp/route');
    const res = await POST(call());

    expect(res.status).toBe(200);
  });
});
