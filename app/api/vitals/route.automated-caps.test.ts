import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const HUMAN_DAILY_CAP = 3;
const AUTOMATED_DAILY_CAP = 2;
const AUTOMATED_BURST = 6;

type Command = [op: string, ...args: unknown[]];
const commands: Command[] = [];

function chain() {
  const tx = new Proxy(
    {},
    {
      get: (_target, op: string) =>
        op === 'exec'
          ? async () => []
          : (...args: unknown[]) => {
              commands.push([op, ...args]);
              return tx;
            },
    },
  );
  return tx;
}

function dailyCounter(cap: number) {
  let used = 0;
  return {
    reset: () => {
      used = 0;
    },
    limiter: {
      limit: vi.fn(async () => {
        used += 1;
        return { success: used <= cap };
      }),
    },
  };
}

const humanIpDaily = dailyCounter(HUMAN_DAILY_CAP);
const humanDaily = dailyCounter(HUMAN_DAILY_CAP);
const automatedIpDaily = dailyCounter(AUTOMATED_DAILY_CAP);
const automatedDaily = dailyCounter(AUTOMATED_DAILY_CAP);

vi.mock('@/lib/redis/redis', () => ({
  getRedis: vi.fn(() => ({ multi: chain })),
  hasRedisCredentials: () => true,
}));
vi.mock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '203.0.113.7') }));
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: vi.fn(async () => 'hashed-ip') }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getVitalsLimit: vi.fn(() => ({ limit: vi.fn(async () => ({ success: true })) })),
    getVitalsIpDailyLimit: vi.fn(() => humanIpDaily.limiter),
    getVitalsDailyLimit: vi.fn(() => humanDaily.limiter),
    getVitalsAutomatedIpDailyLimit: vi.fn(() => automatedIpDaily.limiter),
    getVitalsAutomatedDailyLimit: vi.fn(() => automatedDaily.limiter),
  }),
);
vi.mock('@/lib/log/log', () => ({
  log: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const MEASURED = { path: '/', vw: 1280, metrics: [{ name: 'CLS', value: 0.01 }] };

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

const ops = (name: string) => commands.filter(([op]) => op === name);

describe('automated load counts have their own daily caps', () => {
  beforeEach(() => {
    vi.resetModules();
    commands.length = 0;
    for (const counter of [humanIpDaily, humanDaily, automatedIpDaily, automatedDaily]) {
      counter.reset();
    }
  });

  it('stores a human beacon from the same address after automated loads exhausted their cap', async () => {
    for (let load = 0; load < AUTOMATED_BURST; load += 1) {
      expect((await call({ automated: true })).status).toBe(200);
    }
    expect(ops('hincrby')).toHaveLength(AUTOMATED_DAILY_CAP);

    const res = await call(MEASURED);

    expect(res.status).toBe(200);
    expect(ops('lpush')).toHaveLength(1);
  });

  it('spends no human daily budget on an automated load', async () => {
    await call({ automated: true });

    expect(humanIpDaily.limiter.limit).not.toHaveBeenCalled();
    expect(humanDaily.limiter.limit).not.toHaveBeenCalled();
    expect(automatedIpDaily.limiter.limit).toHaveBeenCalledWith('hashed-ip');
    expect(automatedDaily.limiter.limit).toHaveBeenCalledTimes(1);
  });
});
