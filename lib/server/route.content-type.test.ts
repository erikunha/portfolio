import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const handled = vi.fn();

function post(path: string, contentType: string | null, body: string | null): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'x-real-ip': '127.0.0.1',
      ...(contentType === null ? {} : { 'Content-Type': contentType }),
    },
    body: body === null ? null : new TextEncoder().encode(body),
  });
}

const BEACON_SINKS = ['/api/log', '/api/vitals'];

async function send(path: string, contentType: string | null, body: string | null = '{}') {
  const { defineHandler, ok } = await import('@/lib/server/route');
  const route = defineHandler({
    schema: z.object({}),
    maxBodyBytes: 64,
    acceptsBeacons: BEACON_SINKS.includes(path),
    rateLimit: () => ({ limit: async () => ({ success: true }) }),
    async handler({ requestId }) {
      handled();
      return ok({ requestId });
    },
  });
  return route(post(path, contentType, body));
}

describe('defineHandler request content type', () => {
  beforeEach(() => {
    handled.mockClear();
  });

  it.each([
    ['/api/contact', 'text/plain'],
    ['/api/contact', 'application/x-www-form-urlencoded'],
    ['/api/contact', 'multipart/form-data; boundary=x'],
    ['/api/contact', 'application/jsonp'],
    ['/api/contact', 'text/plain; application/json'],
    ['/api/contact', null],
    ['/api/log/forget', 'text/plain;charset=UTF-8'],
    ['/api/log/forget', null],
  ])('answers 415 on %s when the body is sent as %s', async (path, contentType) => {
    const res = await send(path, contentType);

    expect(res.status).toBe(415);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'invalid_body' } });
    expect(handled).not.toHaveBeenCalled();
  });

  it.each(['application/json', 'application/json; charset=utf-8', 'Application/JSON ;x=1'])(
    'accepts %s',
    async (contentType) => {
      const res = await send('/api/contact', contentType);

      expect(res.status).toBe(200);
    },
  );

  it('still answers invalid_json to a request with neither a type nor a body', async () => {
    const res = await send('/api/contact', null, null);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_json' } });
  });

  it.each(BEACON_SINKS)('leaves the %s sink accepting text/plain', async (path) => {
    const res = await send(path, 'text/plain');

    expect(res.status).toBe(200);
  });
});
