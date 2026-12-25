import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { digestText } from '@/features/errors/server/digest-format';
import { readDigestDay } from '@/features/errors/server/digest-store';
import { getErrorLogDailyLimit, getErrorServerDailyLimit } from '@/lib/rate-limit/rate-limit';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

beforeEach(() => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const SECRET_MESSAGE = 'user typed jane@example.com into the form';
const REQUEST_PATH = '/api/ask';
const REQUEST_QUERY = '?token=abc123';

const request = {
  path: `${REQUEST_PATH}${REQUEST_QUERY}`,
  method: 'POST',
  headers: { cookie: 'session=secret', authorization: 'Bearer secret' },
};

const context = {
  routerKind: 'App Router',
  routePath: '/app/api/ask',
  routeType: 'route',
  renderSource: 'react-server-components',
  revalidateReason: undefined,
  renderType: 'dynamic',
} as const;

async function loadHook() {
  const mod = await import('./instrumentation');
  return mod.onRequestError as (e: unknown, r: typeof request, c: typeof context) => Promise<void>;
}

describe('onRequestError', () => {
  let logs: LogSpy;
  let errorLog: LogSpy['error'];

  beforeEach(() => {
    logs = spyOnLog();
    errorLog = logs.error;
  });

  afterEach(() => {
    logs.restore();
  });

  it('logs the digest, path without query, router, route, source and method once', async () => {
    const onRequestError = await loadHook();
    const error = Object.assign(new TypeError(SECRET_MESSAGE), { digest: 'd1g3st' });

    await onRequestError(error, request, context);

    expect(errorLog).toHaveBeenCalledTimes(1);
    const ctx = errorLog.mock.lastCall?.[1];
    expect(ctx).toEqual({
      digest: 'd1g3st',
      errorName: 'TypeError',
      path: REQUEST_PATH,
      method: 'POST',
      routerKind: 'App Router',
      routePath: '/app/api/ask',
      routeType: 'route',
      renderSource: 'react-server-components',
    });
  });

  it('never logs headers, the query string or the error message', async () => {
    const onRequestError = await loadHook();
    await onRequestError(new Error(SECRET_MESSAGE), request, context);

    const serialized = JSON.stringify(errorLog.mock.calls);
    for (const leaked of ['secret', 'abc123', 'jane@example.com', 'cookie']) {
      expect(serialized).not.toContain(leaked);
    }
  });

  it('tolerates a thrown non-error value', async () => {
    const onRequestError = await loadHook();
    await onRequestError('boom', request, context);

    const ctx = errorLog.mock.lastCall?.[1];
    expect(ctx?.errorName).toBe('UnknownError');
    expect(ctx?.digest).toBeUndefined();
  });

  it('awaits the logger before resolving', async () => {
    let finished = false;
    errorLog.mockImplementationOnce(async () => {
      await Promise.resolve();
      finished = true;
    });
    const onRequestError = await loadHook();
    await onRequestError(new Error('x'), request, context);
    expect(finished).toBe(true);
  });
});

describe('onRequestError and the daily digest', () => {
  const CLIENT_DAILY_CAP = 500;
  const SERVER_DAILY_CAP = 100;
  let logs: LogSpy;
  let dayOfMonth = 1;
  let day = '';

  const spend = async (limiter: { limit: () => Promise<unknown> }, times: number) => {
    for (let spent = 0; spent < times; spent += 1) await limiter.limit();
  };
  const defect = () => Object.assign(new TypeError(SECRET_MESSAGE), { digest: '42' });

  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    dayOfMonth += 1;
    day = `2026-12-${String(dayOfMonth).padStart(2, '0')}`;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${day}T12:00:00.000Z`));
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
  });

  it('lists the error in the digest with the client cap spent and without its message', async () => {
    await spend(getErrorLogDailyLimit(), CLIENT_DAILY_CAP);
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    const { totals } = await readDigestDay(day);
    const mail = digestText(day, totals, {
      taggedCount: 0,
      capReached: false,
      truncatedAfterPages: undefined,
    });
    expect(mail).toContain(`[server] TypeError ${context.routePath}`);
    for (const leaked of ['jane@example.com', 'into the form', 'abc123', 'secret']) {
      expect(mail).not.toContain(leaked);
    }
    expect(logs.warn).not.toHaveBeenCalled();
  });

  it('never reads the request headers', async () => {
    const onRequestError = await loadHook();
    const guarded = {
      path: REQUEST_PATH,
      method: 'POST',
      get headers(): typeof request.headers {
        throw new Error('headers were read');
      },
    };

    await onRequestError(defect(), guarded, context);

    expect((await readDigestDay(day)).totals).toHaveLength(1);
  });

  it('stores nothing once the server cap of the day is spent', async () => {
    await spend(getErrorServerDailyLimit(), SERVER_DAILY_CAP);
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    expect((await readDigestDay(day)).totals).toEqual([]);
  });

  it.each([
    ['the limiter', () => redis.failCommand('eval', new Error('limiter down'))],
    ['the store', () => redis.failCommand('set', new Error('store down'))],
  ])('does not throw and only warns when %s is down', async (_part, breakIt) => {
    breakIt();
    const onRequestError = await loadHook();

    await expect(onRequestError(defect(), request, context)).resolves.toBeUndefined();

    expect(logs.warn).toHaveBeenCalledWith('server error record failed', {
      err: expect.any(Error),
    });
    redis.recover();
    expect((await readDigestDay(day)).totals).toEqual([]);
  });
});
