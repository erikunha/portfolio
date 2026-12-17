import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Command = [op: string, ...args: unknown[]];

const commands: Command[] = [];
const exec = vi.fn();
const logError = vi.fn();
const allow = () => ({ limit: vi.fn(async () => ({ success: true })) });

function chain() {
  const tx = new Proxy(
    {},
    {
      get: (_target, op: string) =>
        op === 'exec'
          ? () => exec()
          : (...args: unknown[]) => {
              commands.push([op, ...args]);
              return tx;
            },
    },
  );
  return tx;
}

vi.mock('@/lib/redis/redis', () => ({
  getRedis: vi.fn(() => ({ multi: chain })),
  hasRedisCredentials: () => true,
}));
vi.mock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '203.0.113.7') }));
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: vi.fn(async () => 'hashed-ip') }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getVitalsLimit: vi.fn(allow),
    getVitalsIpDailyLimit: vi.fn(allow),
    getVitalsDailyLimit: vi.fn(allow),
    getVitalsAutomatedIpDailyLimit: vi.fn(allow),
    getVitalsAutomatedDailyLimit: vi.fn(allow),
  }),
);
vi.mock('@/lib/log/log', () => ({
  log: { info: vi.fn(), error: logError, warn: vi.fn(), debug: vi.fn() },
}));

const METRICS = [{ name: 'CLS', value: 0.01 }];

async function call(body: unknown) {
  const { POST } = await import('@/app/api/vitals/route');
  return POST(
    new NextRequest('http://localhost/api/vitals', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

const keptIncrements = () =>
  commands.filter(([op, , field]) => op === 'hincrby' && field === 'kept');

describe('kept counts page views, not beacons', () => {
  beforeEach(() => {
    vi.resetModules();
    commands.length = 0;
    exec.mockReset();
    exec.mockResolvedValue([]);
    logError.mockReset();
  });

  it('counts one kept load for the first beacon of a page view and none for a later one', async () => {
    await call({ path: '/', vw: 1280, firstOfView: true, metrics: METRICS });
    await call({
      path: '/',
      vw: 1280,
      metrics: [{ name: 'INP', value: 40, inputDelay: 1, processing: 30, presentation: 9 }],
    });

    expect(commands.filter(([op]) => op === 'lpush')).toHaveLength(2);
    expect(keptIncrements()).toHaveLength(1);
  });

  it('answers 400 for a firstOfView flag that is not true', async () => {
    const res = await call({ path: '/', vw: 1280, firstOfView: 'yes', metrics: METRICS });

    expect(res.status).toBe(400);
    expect(commands).toEqual([]);
  });
});

describe('a failed automated count never fails the automated client', () => {
  beforeEach(() => {
    vi.resetModules();
    commands.length = 0;
    exec.mockReset();
    exec.mockRejectedValue(new Error('redis down'));
    logError.mockReset();
  });

  it('answers ok and logs the error when the excluded count write fails', async () => {
    const res = await call({ automated: true });

    expect(res.status).toBe(200);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('still answers 503 when a human record write fails', async () => {
    const res = await call({ path: '/', vw: 1280, firstOfView: true, metrics: METRICS });

    expect(res.status).toBe(503);
  });
});
