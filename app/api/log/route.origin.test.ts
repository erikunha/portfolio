import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createErrorStore } from '@/__tests__/helpers/error-store';

const DAY = '2026-12-03';
const AT = `${DAY}T12:00:00.000Z`;
const DAY_SECONDS = 86_400;
const IAB_STACK = [
  'Error: Error invoking postMessage: Java object is gone',
  '    at iabjs://navigation_performance_logger_android:1:4821',
].join('\n');
const OWN_STACK = 'Error: x\n    at https://www.erikunha.dev/_next/static/chunks/a.js:1:2';
const BING_UA = 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

const store = createErrorStore();
const dailyLimit = vi.fn();

async function report(
  message: string,
  stack: string | undefined,
  userAgent: string,
): Promise<Response> {
  const { POST } = await import('@/app/api/log/route');
  return POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      body: JSON.stringify({ level: 'error', release: 'r1', message, stack }),
      headers: { 'Content-Type': 'application/json', 'user-agent': userAgent },
    }),
  );
}

const storedRecords = (): Record<string, unknown>[] =>
  [...store.values.entries()]
    .filter(([key]) => key.startsWith('err:'))
    .map(([, value]) => JSON.parse(String(value)) as Record<string, unknown>);

describe('/api/log report origin tag and cap marker', () => {
  beforeEach(() => {
    vi.resetModules();
    store.reset();
    dailyLimit.mockReset();
    dailyLimit.mockResolvedValue({ success: true });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(AT));
    vi.doMock('@/lib/redis/redis', () => ({ getRedis: () => store.redis() }));
    vi.doMock('@/lib/server/client-ip', () => ({ getClientIp: () => '127.0.0.1' }));
    vi.doMock('@/lib/rate-limit/rate-limit', () => ({
      getErrorLogLimit: () => ({ limit: async () => ({ success: true }) }),
      getErrorLogDailyLimit: () => ({ limit: dailyLimit }),
      getErrorLogIpDailyLimit: () => ({ limit: async () => ({ success: true }) }),
    }));
    vi.doMock('@/lib/server/ip-hash', () => ({ hashIp: async () => 'hashed-ip-test' }));
    vi.doMock('@/lib/log/log', async () =>
      (await import('@/__tests__/helpers/modules')).logModule(),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores a foreign stack report with origin foreign', async () => {
    expect((await report('postMessage gone', IAB_STACK, PHONE_UA)).status).toBe(200);
    expect(storedRecords()).toEqual([expect.objectContaining({ origin: 'foreign' })]);
  });

  it('stores a crawler report with origin crawler', async () => {
    await report('chunk failed', OWN_STACK, BING_UA);
    expect(storedRecords()).toEqual([expect.objectContaining({ origin: 'crawler' })]);
  });

  it('stores an ordinary report with no origin', async () => {
    await report('real failure', OWN_STACK, PHONE_UA);
    const [record] = storedRecords();
    expect(record).toBeDefined();
    expect(record).not.toHaveProperty('origin');
  });

  it('ignores an origin field sent by the client', async () => {
    const { POST } = await import('@/app/api/log/route');
    await POST(
      new NextRequest('http://localhost/api/log', {
        method: 'POST',
        body: JSON.stringify({
          level: 'error',
          message: 'spoof',
          stack: OWN_STACK,
          origin: 'foreign',
        }),
        headers: { 'Content-Type': 'application/json', 'user-agent': PHONE_UA },
      }),
    );
    expect(storedRecords()[0]).not.toHaveProperty('origin');
  });

  it('records the cap under one UTC day key with a two day TTL and stores nothing', async () => {
    dailyLimit.mockResolvedValue({ success: false });
    const res = await report('flood', OWN_STACK, PHONE_UA);
    await report('flood 2', OWN_STACK, PHONE_UA);
    expect(res.status).toBe(200);
    expect(storedRecords()).toEqual([]);
    expect([...store.values.keys()].filter((key) => key.includes(DAY))).toEqual([`errcap:${DAY}`]);
    expect(store.ttls.get(`errcap:${DAY}`)).toBe(DAY_SECONDS * 2);
  });

  it('records no cap marker while the cap holds', async () => {
    await report('fine', OWN_STACK, PHONE_UA);
    expect(store.values.has(`errcap:${DAY}`)).toBe(false);
  });
});
