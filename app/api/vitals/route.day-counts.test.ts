import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Command = [op: string, ...args: unknown[]];

const commands: Command[] = [];
const exec = vi.fn();
const minuteLimit = vi.fn();
const ipDailyLimit = vi.fn();
const dailyLimit = vi.fn();
const automatedIpDailyLimit = vi.fn();
const automatedDailyLimit = vi.fn();
const hasCredentials = vi.fn(() => true);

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
  hasRedisCredentials: () => hasCredentials(),
}));
vi.mock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '203.0.113.7') }));
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: vi.fn(async () => 'hashed-ip') }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getVitalsLimit: vi.fn(() => ({ limit: minuteLimit })),
    getVitalsIpDailyLimit: vi.fn(() => ({ limit: ipDailyLimit })),
    getVitalsDailyLimit: vi.fn(() => ({ limit: dailyLimit })),
    getVitalsAutomatedIpDailyLimit: vi.fn(() => ({ limit: automatedIpDailyLimit })),
    getVitalsAutomatedDailyLimit: vi.fn(() => ({ limit: automatedDailyLimit })),
  }),
);
vi.mock('@/lib/log/log', () => ({
  log: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const DAY_KEY = /^vitals:day:\d{4}-\d{2}-\d{2}$/;
const TTL_S = 21 * 24 * 3600;
const AUTOMATED = { automated: true };
const MEASURED = {
  path: '/',
  vw: 1280,
  firstOfView: true,
  metrics: [{ name: 'CLS', value: 0.01 }],
};

function post(body: unknown) {
  return new NextRequest('http://localhost/api/vitals', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

async function call(body: unknown) {
  const { POST } = await import('@/app/api/vitals/route');
  return POST(post(body));
}

const ops = (name: string) => commands.filter(([op]) => op === name);

describe('POST /api/vitals counts kept and excluded loads per day', () => {
  beforeEach(() => {
    vi.resetModules();
    commands.length = 0;
    for (const spy of [
      exec,
      minuteLimit,
      ipDailyLimit,
      dailyLimit,
      automatedIpDailyLimit,
      automatedDailyLimit,
    ]) {
      spy.mockReset();
    }
    minuteLimit.mockResolvedValue({ success: true });
    ipDailyLimit.mockResolvedValue({ success: true });
    dailyLimit.mockResolvedValue({ success: true });
    automatedIpDailyLimit.mockResolvedValue({ success: true });
    automatedDailyLimit.mockResolvedValue({ success: true });
    exec.mockResolvedValue([]);
    hasCredentials.mockReturnValue(true);
  });

  it('increments the excluded counter of the day for a count-only automated beacon and stores no record', async () => {
    const res = await call(AUTOMATED);

    expect(res.status).toBe(200);
    expect(ops('lpush')).toEqual([]);
    const [incr] = ops('hincrby');
    expect(incr).toEqual(['hincrby', expect.stringMatching(DAY_KEY), 'excluded', 1]);
    expect(ops('expire')).toContainEqual(['expire', incr?.[1], TTL_S]);
  });

  it('increments the kept counter of the day beside the records of a measured beacon', async () => {
    await call(MEASURED);

    expect(ops('lpush')).toHaveLength(1);
    const [incr] = ops('hincrby');
    expect(incr).toEqual(['hincrby', expect.stringMatching(DAY_KEY), 'kept', 1]);
    expect(ops('expire')).toContainEqual(['expire', incr?.[1], TTL_S]);
  });

  it.each([
    ['automated per-IP daily', () => automatedIpDailyLimit.mockResolvedValue({ success: false })],
    ['automated global daily', () => automatedDailyLimit.mockResolvedValue({ success: false })],
  ])('counts nothing past the %s cap', async (_label, trip) => {
    trip();

    const res = await call(AUTOMATED);

    expect(res.status).toBe(200);
    expect(commands).toEqual([]);
  });

  it('answers ok and counts nothing without Redis credentials', async () => {
    hasCredentials.mockReturnValue(false);

    const res = await call(AUTOMATED);

    expect(res.status).toBe(200);
    expect(commands).toEqual([]);
    expect(automatedIpDailyLimit).not.toHaveBeenCalled();
  });

  it.each([
    ['automated false', { automated: false }],
    ['a user agent beside the flag', { automated: true, userAgent: 'HeadlessChrome' }],
    ['metrics beside the flag', { automated: true, metrics: MEASURED.metrics }],
  ])('answers 400 and counts nothing for %s', async (_label, body) => {
    const res = await call(body);

    expect(res.status).toBe(400);
    expect(commands).toEqual([]);
  });
});
