import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@upstash/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@upstash/redis')>()),
  Redis: { fromEnv: () => fakeRedisModule(redis).getRedis() },
}));

const SINKS = [
  { name: 'log', load: () => import('@/app/api/log/route') },
  { name: 'vitals', load: () => import('@/app/api/vitals/route') },
];

describe('the routes that receive browser beacons', () => {
  it.each(SINKS)('$name reads a text/plain body from any origin header', async ({ name, load }) => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    const { POST } = await load();
    const response = await POST(
      new NextRequest(`https://www.erikunha.dev/api/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', origin: 'https://other.example' },
        body: 'not json',
      }),
    );

    expect(response.status).toBe(HTTP_STATUS.badRequest);
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_json' } });
  });
});
