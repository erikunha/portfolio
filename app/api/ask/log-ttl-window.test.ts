import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_KV_TTL_S, askLogDatesInTtl } from '@/features/ask/server/interaction-log';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const MS_PER_SECOND = 1000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

describe('askLogDatesInTtl', () => {
  it.each([
    ['just after UTC midnight', '2026-11-06T00:00:00.001Z'],
    ['midday', '2026-11-06T12:00:00.000Z'],
    ['just before UTC midnight', '2026-11-06T23:59:59.999Z'],
  ])(
    'covers the key date of every record still alive, %s: a record written at the last instant before expiry has a date the sweep must list',
    (_label, iso) => {
      const now = new Date(iso);
      const dates = askLogDatesInTtl(now);
      const oldestAlive = now.getTime() - ASK_KV_TTL_S * MS_PER_SECOND + 1;
      for (let written = oldestAlive; written <= now.getTime(); written += 3_600_000) {
        expect(dates, `a record written ${dayOf(written)} is alive and must be listed`).toContain(
          dayOf(written),
        );
      }
      expect(dates).toContain(dayOf(oldestAlive));
      expect(dates).toContain(dayOf(now.getTime()));
    },
  );

  it('lists each date once', () => {
    const dates = askLogDatesInTtl(new Date('2026-11-06T12:00:00.000Z'));
    expect(new Set(dates).size).toBe(dates.length);
  });
});

describe('/api/log/forget reaches a key in its final day before expiry', () => {
  let logs: LogSpy;
  const REAL_UUID = '11111111-2222-4333-8444-555555555555';
  const NOW = new Date('2026-11-06T12:00:00.000Z');

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
  });

  it('deletes the key dated exactly the TTL ago', async () => {
    const oldestAlive = NOW.getTime() - ASK_KV_TTL_S * MS_PER_SECOND;
    const key = `ask:log:${dayOf(oldestAlive)}:${REAL_UUID}`;
    vi.setSystemTime(oldestAlive + 1);
    await redis.set(key, { requestId: REAL_UUID }, { ex: ASK_KV_TTL_S });
    vi.setSystemTime(NOW);
    expect(await redis.get(key)).toMatchObject({ requestId: REAL_UUID });
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(
      askRequest({ requestId: REAL_UUID }, { url: 'http://localhost/api/log/forget' }),
    );
    expect(res.status).toBe(200);
    const keys = (redis.callsOf('del')[0]?.args ?? []).map(String);
    expect(keys).toContain(key);
    expect(await redis.get(key)).toBeNull();
  });
});
