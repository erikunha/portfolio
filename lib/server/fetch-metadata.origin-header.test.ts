import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const CANONICAL = 'www.erikunha.dev';

const BEACON_SINKS = ['/api/log', '/api/vitals'];

async function send(path: string, host: string, extra: Record<string, string>) {
  const { defineHandler, ok } = await import('@/lib/server/route');
  const route = defineHandler({
    schema: z.object({}),
    maxBodyBytes: 64,
    acceptsBeacons: BEACON_SINKS.includes(path),
    rateLimit: () => ({ limit: async () => ({ success: true }) }),
    handler: async ({ requestId }) => ok({ requestId }),
  });
  return route(
    new NextRequest(`http://localhost:3000${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-real-ip': '127.0.0.1', host, ...extra },
      body: '{}',
    }),
  );
}

describe('origin check when Sec-Fetch-Site is absent', () => {
  it.each([
    [CANONICAL, 'https://evil.example'],
    [CANONICAL, `https://${CANONICAL}.evil.example`],
    [CANONICAL, 'https://erikunha.dev.evil.example'],
    [CANONICAL, 'null'],
    [CANONICAL, 'not an origin'],
    ['localhost:3000', 'http://localhost:4000'],
  ])('refuses a request to %s from Origin %s', async (host, origin) => {
    const res = await send('/api/contact', host, { origin });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: 'forbidden_origin' } });
  });

  it.each([
    [CANONICAL, `https://${CANONICAL}`],
    ['WWW.ERIKUNHA.DEV', `https://${CANONICAL}`],
    ['localhost:3000', 'http://localhost:3000'],
    ['portfolio-abc123.vercel.app', 'https://portfolio-abc123.vercel.app'],
  ])('accepts a request to %s from its own Origin %s', async (host, origin) => {
    const res = await send('/api/contact', host, { origin });

    expect(res.status).toBe(200);
  });

  it('accepts a request with neither Origin nor Sec-Fetch-Site', async () => {
    const res = await send('/api/contact', CANONICAL, {});

    expect(res.status).toBe(200);
  });

  it('lets Sec-Fetch-Site decide when the browser sends it', async () => {
    const res = await send('/api/contact', CANONICAL, {
      'Sec-Fetch-Site': 'same-origin',
      origin: 'https://evil.example',
    });

    expect(res.status).toBe(200);
  });

  it.each(BEACON_SINKS)('leaves the %s sink unchecked', async (path) => {
    const res = await send(path, CANONICAL, { origin: 'https://evil.example' });

    expect(res.status).toBe(200);
  });
});
