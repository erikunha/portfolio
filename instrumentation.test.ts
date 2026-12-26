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
  const CAP_MARKER_TTL_S = 172_800;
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
    vi.restoreAllMocks();
    logs.restore();
    vi.useRealTimers();
  });

  const passMidnightInLimiter = () => {
    const limiter = getErrorServerDailyLimit();
    const judge = limiter.limit.bind(limiter);
    vi.setSystemTime(new Date(`${day}T23:59:59.900Z`));
    vi.spyOn(limiter, 'limit').mockImplementation(async () => {
      const verdict = await judge();
      vi.setSystemTime(Date.now() + 200);
      return verdict;
    });
  };
  const nextDay = () => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

  it('lists the error in the digest with the client cap spent and without its message', async () => {
    await spend(getErrorLogDailyLimit(), CLIENT_DAILY_CAP);
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    const { totals } = await readDigestDay(day);
    const mail = digestText(day, totals, {
      taggedCount: 0,
      cappedSources: [],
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

  it('logs the error and stores nothing on the Edge runtime, which cannot fingerprint it', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    redis.clearCalls();
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    expect(logs.error).toHaveBeenCalledOnce();
    expect(redis.calls).toEqual([]);
  });

  it('stores nothing once the server cap of the day is spent', async () => {
    await spend(getErrorServerDailyLimit(), SERVER_DAILY_CAP);
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    expect((await readDigestDay(day)).totals).toEqual([]);
  });

  it('warns and marks the server cap when the spent cap drops a record', async () => {
    await spend(getErrorServerDailyLimit(), SERVER_DAILY_CAP);
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    expect(logs.warn).toHaveBeenCalledWith('server error daily cap reached, dropping record', {
      routePath: context.routePath,
    });
    expect(await redis.get(`errcapsrv:${day}`)).toBe(1);
    expect(await redis.ttl(`errcapsrv:${day}`)).toBe(CAP_MARKER_TTL_S);
    expect(await redis.get(`errcap:${day}`)).toBeNull();
  });

  it('marks the server cap once for five dropped errors', async () => {
    await spend(getErrorServerDailyLimit(), SERVER_DAILY_CAP);
    const onRequestError = await loadHook();

    for (let dropped = 0; dropped < 5; dropped += 1) {
      await onRequestError(defect(), request, context);
    }

    expect(await redis.get(`errcapsrv:${day}`)).toBe(1);
  });

  it('marks the day the limiter judged when midnight passes before the marker', async () => {
    await spend(getErrorServerDailyLimit(), SERVER_DAILY_CAP);
    passMidnightInLimiter();
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    expect(await redis.get(`errcapsrv:${day}`)).toBe(1);
    expect(await redis.get(`errcapsrv:${nextDay()}`)).toBeNull();
  });

  it('files the record under the day the limiter judged when midnight passes', async () => {
    passMidnightInLimiter();
    const onRequestError = await loadHook();

    await onRequestError(defect(), request, context);

    expect((await readDigestDay(day)).totals).toHaveLength(1);
    expect((await readDigestDay(nextDay())).totals).toEqual([]);
  });

  it('only warns when the cap marker cannot be written', async () => {
    await spend(getErrorServerDailyLimit(), SERVER_DAILY_CAP);
    redis.failCommand('incr', new Error('store down'));
    const onRequestError = await loadHook();

    await expect(onRequestError(defect(), request, context)).resolves.toBeUndefined();

    expect(logs.warn).toHaveBeenCalledWith('error-log cap marker failed', {
      requestId: expect.any(String),
      err: expect.any(Error),
    });
    expect(logs.warn).not.toHaveBeenCalledWith('server error record failed', expect.anything());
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

describe('onRequestError and a slow store', () => {
  const REQUEST_CONTEXT = Symbol.for('@next/request-context');
  let logs: LogSpy;

  beforeEach(() => {
    logs = spyOnLog();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, REQUEST_CONTEXT);
    vi.restoreAllMocks();
    logs.restore();
  });

  async function startAgainstSlowStore() {
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const limit = vi.spyOn(getErrorServerDailyLimit(), 'limit').mockImplementation(async () => {
      await gate;
      throw new Error('limiter down');
    });
    const onRequestError = await loadHook();
    const state = { resolved: false };
    const hook = onRequestError(new Error('x'), request, context).then(() => {
      state.resolved = true;
    });
    await vi.waitFor(() => expect(limit).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    return { hook, state, release };
  }

  it('does not delay the response where the platform keeps the function alive', async () => {
    const kept: Promise<unknown>[] = [];
    const waitUntil = (promise: Promise<unknown>) => {
      kept.push(promise);
    };
    Object.assign(globalThis, { [REQUEST_CONTEXT]: { get: () => ({ waitUntil }) } });

    const { state, release } = await startAgainstSlowStore();

    expect(state.resolved).toBe(true);
    expect(kept).toHaveLength(1);
    release();
    await kept[0];
    expect(logs.warn.mock.calls).toEqual([['server error record failed', expect.anything()]]);
  });

  it('waits for the write when nothing can keep the function alive', async () => {
    const { hook, state, release } = await startAgainstSlowStore();

    expect(state.resolved).toBe(false);
    release();
    await hook;
    expect(logs.warn.mock.calls).toEqual([['server error record failed', expect.anything()]]);
  });
});
