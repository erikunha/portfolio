import { NextRequest } from 'next/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { hashIp } from '@/lib/server/ip-hash';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const IP = '127.0.0.1';
const DAY_MS = 86_400_000;
let now = Date.parse('2026-12-03T12:00:00Z');
let logs: LogSpy;

function day(): string {
  return new Date().toISOString().slice(0, 10);
}

function recordKey(message: string, stack?: string): string {
  return `err:unknown:${day()}:${errorFingerprint({ message, stack })}`;
}

function globalCapKey(): string {
  return `rl:errlog:day:global:${Math.floor(Date.now() / DAY_MS)}`;
}

function ipCapKey(identifier: string): string {
  return `rl:errlog:ipday:${identifier}:${Math.floor(Date.now() / DAY_MS)}`;
}

describe('/api/log endpoint', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    vi.useFakeTimers({ toFake: ['Date'] });
    now += DAY_MS;
    vi.setSystemTime(now);
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
  });

  function makeRequest(body: Record<string, unknown>): NextRequest {
    return new NextRequest('http://localhost/api/log', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'x-real-ip': IP },
    });
  }

  it('persists a valid error to KV with the err: prefix and a 7-day TTL', async () => {
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: 'boom in the browser' }));

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; requestId: string };
    expect(body.ok).toBe(true);
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('x-request-id')).toBe(body.requestId);

    const key = recordKey('boom in the browser');
    expect(await redis.get(key)).toMatchObject({ message: 'boom in the browser' });
    expect(await redis.ttl(key)).toBe(604_800);
  });

  it('stores no ipHash in the err: record (personal-data-free design)', async () => {
    const { POST } = await import('@/app/api/log/route');
    await POST(makeRequest({ level: 'error', message: 'boom' }));

    const record = (await redis.get(recordKey('boom'))) as Record<string, unknown>;
    expect('ipHash' in record).toBe(false);
    expect(record.message).toBe('boom');
  });

  it('skips KV persistence for [smoke]-prefixed messages', async () => {
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: '[smoke] CI probe' }));
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('[smoke] CI probe'))).toBeNull();
  });

  it('rejects a malformed payload with a 400 validation error', async () => {
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'debug', message: 'x' }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: false; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('validation_failed');
  });

  it('stops writing records once the daily cap is spent, still answering ok so a flood cannot fill the store', async () => {
    await redis.set(globalCapKey(), 500);
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: 'flood' }));
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('flood'))).toBeNull();
  });

  it('stops one IP from spending the shared daily cap, still answering ok', async () => {
    await redis.set(ipCapKey(await hashIp(IP)), 50);
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: 'one ip flood' }));
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('one ip flood'))).toBeNull();
    expect(
      await redis.get(globalCapKey()),
      'a record dropped for one IP must not consume the shared daily budget',
    ).toBeNull();
  });

  it('keys the per-IP daily cap on the salted ip hash, never the raw address', async () => {
    const { POST } = await import('@/app/api/log/route');
    await POST(makeRequest({ level: 'error', message: 'who' }));
    expect(await redis.get(ipCapKey(await hashIp(IP)))).toBe(1);
    expect(await redis.get(ipCapKey(IP))).toBeNull();
  });

  it('stores at most 4 KB of a stack trace', async () => {
    const { POST } = await import('@/app/api/log/route');
    const stack = '    at f (a.js:1:2)\n'.repeat(800);
    await POST(makeRequest({ level: 'error', message: 'deep', stack }));
    const record = (await redis.get(recordKey('deep', stack))) as { stack: string };
    expect(record.stack).toHaveLength(4096);
  });

  it('keeps recording when the daily cap check itself fails', async () => {
    redis.failCommand('evalsha', new Error('Upstash down'));
    redis.failCommand('eval', new Error('Upstash down'));
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: 'still wanted' }));
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('still wanted'))).toMatchObject({ message: 'still wanted' });
    expect(logs.warn).toHaveBeenCalledWith(
      'error-log daily cap unavailable, recording anyway',
      expect.anything(),
    );
  });

  it('rejects a ts longer than an ISO timestamp so the field cannot carry payload', async () => {
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: 'x', ts: 't'.repeat(200) }));
    expect(res.status).toBe(400);
    expect(await redis.get(recordKey('x'))).toBeNull();
  });

  it('returns storage_unavailable (503) when the KV write throws', async () => {
    redis.failCommand('set', new Error('Upstash down'));
    const { POST } = await import('@/app/api/log/route');
    const res = await POST(makeRequest({ level: 'error', message: 'boom' }));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { ok: false; error: { code: string } };
    expect(body.error.code).toBe('storage_unavailable');
  });
});

describe('lib/ip-hash', () => {
  it('hashIp returns a stable 16-char hex digest, distinct per IP', async () => {
    const { hashIp } = await import('@/lib/server/ip-hash');
    const a1 = await hashIp('203.0.113.7');
    const a2 = await hashIp('203.0.113.7');
    const b = await hashIp('198.51.100.1');

    expect(a1).toBe(a2);
    expect(a1).toMatch(/^[0-9a-f]{16}$/);
    expect(a1).not.toBe(b);
  });
});

describe('client error bridge', () => {
  let bridge: typeof import('@/lib/errors/error-bridge.client');

  beforeAll(async () => {
    bridge = await import('@/lib/errors/error-bridge.client');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs a structured payload to /api/log on an unhandled window error', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    window.dispatchEvent(
      new ErrorEvent('error', { message: 'kaboom-unique', error: new Error('kaboom-unique') }),
    );

    expect(fetchMock).toHaveBeenCalledWith('/api/log', expect.objectContaining({ method: 'POST' }));
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const init = call[1];
    const payload = JSON.parse(String(init.body)) as { level: string; message: string };
    expect(payload.level).toBe('error');
    expect(payload.message).toBe('kaboom-unique');
  });

  it('dedupes a replayed identical error inside the 100ms tail window', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const err = new Error('replayed-unique');
    window.dispatchEvent(new ErrorEvent('error', { message: 'replayed-unique', error: err }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'replayed-unique', error: err }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'replayed-unique', error: err }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('exposes a MAX_DEDUP_SIZE cap to bound the dedup Map', () => {
    expect(typeof bridge.MAX_DEDUP_SIZE).toBe('number');
    expect(bridge.MAX_DEDUP_SIZE).toBeGreaterThan(0);
  });
});
