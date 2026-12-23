import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { log } from '@/lib/log/log';
import * as redisModule from '@/lib/redis/redis';
import { hashIp } from '@/lib/server/ip-hash';
import { isoWeek } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const IP = '203.0.113.7';
const weekKey = () => `vitals:${isoWeek(new Date())}`;
const dailyKey = (prefix: string, subject: string) =>
  `rl:vitals:${prefix}:${subject}:${Math.floor(Date.now() / 86_400_000)}`;
const minuteKey = (subject: string) => `rl:vitals:${subject}:${Math.floor(Date.now() / 60_000)}`;
let nextTime = Date.parse('2026-12-01T12:00:00Z');

const VALID = {
  path: '/pt/cv',
  vw: 390,
  release: 'abc1234',
  metrics: [
    {
      name: 'LCP',
      value: 3100,
      ttfb: 400,
      loadDelay: 100,
      loadDuration: 300,
      renderDelay: 2300,
      tag: 'h1',
      landmark: 'bio',
      nav: 'navigate',
    },
    {
      name: 'INP',
      value: 260,
      input: 'pointer',
      inputDelay: 20,
      processing: 200,
      presentation: 40,
      tag: 'button',
      landmark: 'sec-contact',
      loadState: 'complete',
    },
    { name: 'CLS', value: 0.0312, tag: 'img', landmark: 'bio' },
  ],
};

function post(body: unknown, init: { raw?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest('http://localhost/api/vitals', {
    method: 'POST',
    body: init.raw ?? JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': IP, ...init.headers },
  });
}

async function call(request: NextRequest) {
  const { POST } = await import('@/app/api/vitals/route');
  return POST(request);
}

async function storedRecords() {
  return (await redis.lrange(weekKey(), 0, -1)).reverse();
}

describe('POST /api/vitals', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(nextTime));
    nextTime += 2 * 86_400_000;
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('stores one compact record per metric under the weekly key with a 21 day TTL and a cap', async () => {
    await redis.lpush(weekKey(), ...Array.from({ length: 6000 }, (_, index) => index));
    const res = await call(post(VALID));

    expect(res.status).toBe(200);
    expect(await redis.ttl(weekKey())).toBe(21 * 24 * 3600);
    const records = await storedRecords();
    expect(records).toHaveLength(6000);
    expect(records[0]).toBe(3);
    expect(records.slice(-3)).toEqual([
      {
        name: 'LCP',
        value: 3100,
        route: 'cv',
        locale: 'pt',
        device: 'mobile',
        release: 'abc1234',
        nav: 'navigate',
        el: 'h1@bio',
        parts: { ttfb: 400, loadDelay: 100, loadDuration: 300, renderDelay: 2300 },
      },
      {
        name: 'INP',
        value: 260,
        route: 'cv',
        locale: 'pt',
        device: 'mobile',
        release: 'abc1234',
        el: 'button@sec-contact',
        input: 'pointer',
        loadState: 'complete',
        parts: { inputDelay: 20, processing: 200, presentation: 40 },
      },
      {
        name: 'CLS',
        value: 0.0312,
        route: 'cv',
        locale: 'pt',
        device: 'mobile',
        release: 'abc1234',
        el: 'img@bio',
      },
    ]);
  });

  it('keeps no path, query, address, user agent or hash in any stored record', async () => {
    await call(
      post(
        { ...VALID, path: '/cv?token=secret-value' },
        { headers: { 'User-Agent': 'Mozilla/5.0 UniqueAgent', 'x-forwarded-for': '203.0.113.7' } },
      ),
    );

    const stored = JSON.stringify(await storedRecords());
    for (const fragment of [
      'secret-value',
      'token',
      '203.0.113.7',
      'UniqueAgent',
      await hashIp(IP),
    ]) {
      expect(stored).not.toContain(fragment);
    }
  });

  it('reduces an unknown tag or landmark to other so labels stay a bounded set', async () => {
    await call(
      post({
        path: '/',
        vw: 1280,
        metrics: [{ name: 'CLS', value: 0.2, tag: 'x-secret-widget', landmark: 'user-4821' }],
      }),
    );

    expect((await storedRecords())[0]).toMatchObject({
      el: 'other@other',
      route: 'home',
      device: 'desktop',
    });
  });

  it.each([
    ['sec-projects', 'other@sec-projects'],
    ['bio', 'other@bio'],
  ])('keeps the landmark of an id-only selector (#%s) as %s', async (landmark, el) => {
    await call(post({ path: '/', vw: 1280, metrics: [{ name: 'CLS', value: 0.2, landmark }] }));

    expect((await storedRecords())[0]).toMatchObject({ el });
  });

  it('stores no label for an id-only selector with a contact field id outside the landmarks', async () => {
    await call(
      post({
        path: '/',
        vw: 1280,
        metrics: [{ name: 'CLS', value: 0.2, landmark: 'contact-email' }],
      }),
    );

    expect((await storedRecords())[0]).not.toHaveProperty('el');
  });

  it('answers ok without logging or writing when Redis credentials are absent', async () => {
    vi.spyOn(redisModule, 'hasRedisCredentials').mockReturnValue(false);

    const res = await call(post(VALID));

    expect(res.status).toBe(200);
    expect(log.warn).not.toHaveBeenCalled();
    expect(await redis.get(dailyKey('ipday', await hashIp(IP)))).toBeNull();
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it('files a path outside the known routes under other', async () => {
    await call(post({ path: '/some/deep/page', vw: 1024, metrics: [{ name: 'CLS', value: 0 }] }));

    expect((await storedRecords())[0]).toMatchObject({ route: 'other', locale: 'en' });
  });

  it.each([
    ['an unknown metric', { ...VALID, metrics: [{ name: 'FCP', value: 1 }] }],
    ['no metrics', { ...VALID, metrics: [] }],
    ['a repeated metric', { ...VALID, metrics: [VALID.metrics[2], VALID.metrics[2]] }],
    ['a negative value', { ...VALID, metrics: [{ name: 'CLS', value: -1 }] }],
    ['a value past the cap', { ...VALID, metrics: [{ name: 'CLS', value: 1e9 }] }],
    ['an LCP without its subparts', { ...VALID, metrics: [{ name: 'LCP', value: 100 }] }],
    ['a missing path', { vw: 1, metrics: VALID.metrics }],
  ])('answers 400 and writes nothing for %s', async (_label, body) => {
    const res = await call(post(body));

    expect(res.status).toBe(400);
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it('answers 400 for a body that is not JSON', async () => {
    const res = await call(post(undefined, { raw: '{not json' }));

    expect(res.status).toBe(400);
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it('answers 413 past the 2 KB body cap before parsing', async () => {
    const res = await call(post({ ...VALID, release: 'x'.repeat(4096) }));

    expect(res.status).toBe(413);
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it('answers 429 and writes nothing when the per-minute limit rejects', async () => {
    await redis.set(minuteKey(await hashIp(IP)), 30);

    const res = await call(post(VALID));

    expect(res.status).toBe(429);
    expect(await redis.get(dailyKey('ipday', await hashIp(IP)))).toBeNull();
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it('refuses a cross-site request before touching Redis', async () => {
    const res = await call(post(VALID, { headers: { 'Sec-Fetch-Site': 'cross-site' } }));

    expect(res.status).toBe(403);
    expect(await redis.get(minuteKey(await hashIp(IP)))).toBeNull();
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it.each([
    ['per-IP daily', async () => redis.set(dailyKey('ipday', await hashIp(IP)), 40)],
    ['global daily', () => redis.set(dailyKey('day', 'global'), 20_000)],
  ])('drops the record and still answers ok past the %s cap', async (_label, trip) => {
    await trip();

    const res = await call(post(VALID));

    expect(res.status).toBe(200);
    expect(await redis.lrange(weekKey(), 0, -1)).toEqual([]);
  });

  it.each<[string, unknown, number, () => unknown]>([
    ['a stored beacon', VALID, VALID.metrics.length, () => undefined],
    ['an automated load', { automated: true }, 0, () => undefined],
    [
      'a record dropped by the global cap',
      VALID,
      0,
      () => redis.set(dailyKey('day', 'global'), 20_000),
    ],
    [
      'a deployment without Redis',
      VALID,
      0,
      () => vi.spyOn(redisModule, 'hasRedisCredentials').mockReturnValue(false),
    ],
  ])(
    'answers %s with the same request id in the body and the header',
    async (_l, body, stored, arrange) => {
      await arrange();

      const res = await call(post(body));

      expect(res.status).toBe(200);
      const { requestId } = (await res.json()) as { requestId: string };
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(res.headers.get('x-request-id')).toBe(requestId);
      expect(await redis.lrange(weekKey(), 0, -1)).toHaveLength(stored);
    },
  );

  it.each([
    ['per-IP daily', async () => redis.set(dailyKey('ipday', await hashIp(IP)), 40)],
    ['global daily', () => redis.set(dailyKey('day', 'global'), 20_000)],
  ])('names the request in the warning when the %s cap drops its record', async (_label, trip) => {
    await trip();

    const res = await call(post(VALID));

    const { requestId } = (await res.json()) as { requestId: string };
    expect(log.warn).toHaveBeenCalledWith(expect.any(String), { requestId });
  });

  const automated = { automated: true };

  it.each<[string, unknown, string, () => Promise<unknown>]>([
    [
      'per-IP cap on a record',
      VALID,
      'record',
      async () => redis.set(dailyKey('ipday', await hashIp(IP)), 40),
    ],
    ['global cap on a record', VALID, 'record', () => redis.set(dailyKey('day', 'global'), 20_000)],
    [
      'per-IP cap on an automated load',
      automated,
      'automated load count',
      async () => redis.set(dailyKey('auto:ipday', await hashIp(IP)), 40),
    ],
    [
      'global cap on an automated load',
      automated,
      'automated load count',
      () => redis.set(dailyKey('auto:day', 'global'), 5_000),
    ],
  ])('tells the operator what the %s dropped', async (_label, beacon, dropped, trip) => {
    await trip();
    redis.clearCalls();

    const res = await call(post(beacon));

    expect(res.status).toBe(200);
    expect(redis.callsOf('lpush')).toEqual([]);
    expect(redis.callsOf('hincrby')).toEqual([]);
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining(`cap reached, dropping ${dropped}`),
      expect.anything(),
    );
  });

  it('logs a failed write under the request id it answers with', async () => {
    redis.failCommand('lpush', new Error('redis down'));

    const res = await call(post(VALID));

    const body = (await res.json()) as { requestId: string; error: { message: string } };
    expect(body.error.message).toEqual(expect.stringMatching(/\S/));
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('write failed'), {
      requestId: body.requestId,
      err: expect.any(Error),
    });
  });

  it('tells a client over the per-minute limit why it was refused', async () => {
    await redis.set(minuteKey(await hashIp(IP)), 30);

    const res = await call(post(VALID));

    const { error } = (await res.json()) as { error: { code: string; message: string } };
    expect(error.code).toBe('rate_limited');
    expect(error.message).toEqual(expect.stringMatching(/\S/));
  });

  it('records anyway when a daily cap check throws', async () => {
    redis.failCommand('evalsha', new Error('redis down'));
    redis.failCommand('eval', new Error('redis down'));

    const res = await call(post(VALID));

    expect(res.status).toBe(200);
    expect(await redis.lrange(weekKey(), 0, -1)).toHaveLength(3);
    expect(log.warn).toHaveBeenCalledWith(
      'vitals per-IP daily cap unavailable, recording anyway',
      expect.objectContaining({ err: expect.any(Error) }),
    );
    expect(log.warn).toHaveBeenCalledWith(
      'vitals daily cap unavailable, recording anyway',
      expect.objectContaining({ err: expect.any(Error) }),
    );
  });

  it('answers 503 storage_unavailable when the write fails', async () => {
    redis.failCommand('lpush', new Error('redis down'));

    const res = await call(post(VALID));

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'storage_unavailable' } });
  });
});
