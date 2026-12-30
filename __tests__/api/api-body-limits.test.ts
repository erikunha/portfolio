import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const limiter = vi.hoisted(() => ({ admits: true, calls: 0 }));

vi.mock('@upstash/ratelimit', () => {
  function Ratelimit(this: object) {
    Object.assign(this, {
      limit: async () => {
        limiter.calls += 1;
        return { success: limiter.admits, reset: 0 };
      },
    });
  }
  Ratelimit.slidingWindow = () => ({});
  Ratelimit.fixedWindow = () => ({});
  return { Ratelimit };
});
vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const post = (path: string, bytes: number) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'.padEnd(bytes),
  });

function untouchedStreamPost(path: string): { request: NextRequest; wasRead: () => boolean } {
  let read = false;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        read = true;
        controller.enqueue(new TextEncoder().encode('{}'));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const init: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    duplex: 'half',
  };
  const request = new NextRequest(
    `http://localhost${path}`,
    init as ConstructorParameters<typeof NextRequest>[1],
  );
  return { request, wasRead: () => read };
}

const ROUTES = [
  ['/api/ask', () => import('@/app/api/ask/route'), 8_192],
  ['/api/contact', () => import('@/app/api/contact/route'), 16_384],
  ['/api/log', () => import('@/app/api/log/route'), 32_768],
] as const;

describe.each(ROUTES)('%s body limit', (path, loadRoute, limit) => {
  let logs: LogSpy;

  beforeEach(async () => {
    limiter.admits = true;
    limiter.calls = 0;
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
  });

  it(`answers 400 for invalid fields in a JSON body of exactly ${limit} bytes`, async () => {
    const { POST } = await loadRoute();
    const response = await POST(post(path, limit));
    expect(response.status).toBe(400);
  });

  it(`answers 413 to a body over ${limit} bytes once the rate limiter has admitted the request`, async () => {
    const { POST } = await loadRoute();
    const response = await POST(post(path, limit + 1));
    expect(response.status).toBe(413);
    expect(limiter.calls).toBeGreaterThan(0);
  });

  it('does not read the body of a request the rate limiter refuses', async () => {
    limiter.admits = false;
    const { POST } = await loadRoute();
    const { request, wasRead } = untouchedStreamPost(path);
    const response = await POST(request);
    expect(response.status).toBe(429);
    expect(
      wasRead(),
      'buffering the body before the limiter lets a slow-drip sender hold a function instance for free',
    ).toBe(false);
  });
});
