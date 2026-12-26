import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';
import { readDigestDay } from './digest-store';
import { markCapReached, serverErrorReport, storeErrorReport } from './error-store';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const DAY = '2026-12-04';
const RELEASE = 'abc1234';
const ROUTE = '/app/api/contact/route';
const FRAME = '    at handler (file:///var/task/a.js:1:2)';

const thrown = (message: string, stack: string): TypeError =>
  Object.assign(new TypeError(message), { stack });

const exampleError = () =>
  thrown('bad value\nsecret@example.com', `TypeError: bad value\nsecret@example.com\n${FRAME}`);

async function fingerprints(): Promise<string[]> {
  const members = await redis.smembers(`errday:${DAY}`);
  return members.map((member) => String(member).split(':')[1] ?? '').sort();
}

const storedRecord = async (fingerprint: string) =>
  redis.get(`err:${RELEASE}:${DAY}:${fingerprint}`) as Promise<Record<string, unknown>>;

async function postClientReport(body: Record<string, unknown>): Promise<Response> {
  const { POST } = await import('@/app/api/log/route');
  return POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level: 'error', release: RELEASE, ...body }),
    }),
  );
}

const storeServer = (error: unknown, digest?: string) =>
  storeErrorReport(serverErrorReport(error, ROUTE, digest), {
    source: 'server',
    errId: 'e1',
    requestId: 'e1',
    day: DAY,
  });

beforeEach(async () => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DAY}T12:00:00.000Z`));
  vi.stubEnv('RELEASE', RELEASE);
  spyOnLog();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('serverErrorReport', () => {
  it('keeps the name, the route and the frames, and none of the message', () => {
    expect(serverErrorReport(exampleError(), ROUTE, '42')).toEqual({
      level: 'error',
      message: `[server] TypeError ${ROUTE}`,
      stack: FRAME,
      release: RELEASE,
      digest: '42',
    });
  });

  it('keeps no line that only looks like a frame and no query string', () => {
    const stale = [
      'Error: jane@example.com wrote',
      'at my desk, key sk-live-123',
      '    at fetch (https://api.example.com/v1?token=abc123:3:4)',
      FRAME,
    ].join('\n');

    const report = serverErrorReport(thrown('replaced later', stale), ROUTE, undefined);

    expect(report.stack).toBe(`    at fetch (https://api.example.com/v1:3:4)\n${FRAME}`);
  });

  it('drops a digest and a name that could carry text', () => {
    const error = Object.assign(new Error('x'), { name: 'jane@example.com' });

    const report = serverErrorReport(error, ROUTE, 'mail jane@example.com');

    expect(report.message).toBe(`[server] Error ${ROUTE}`);
    expect(report.digest).toBeUndefined();
  });

  it('has no stack for a thrown value that is not an error', () => {
    const report = serverErrorReport('jane@example.com', ROUTE, undefined);

    expect(report).toEqual({
      level: 'error',
      message: `[server] UnknownError ${ROUTE}`,
      release: RELEASE,
    });
  });
});

describe('storeErrorReport', () => {
  it('stores a server error that the daily digest reads as untagged', async () => {
    await storeServer(exampleError(), '42');

    const { totals } = await readDigestDay(DAY);

    expect(totals).toEqual([
      expect.objectContaining({
        fingerprint: expect.stringMatching(/^srv-[0-9a-f]{16}$/),
        message: `[server] TypeError ${ROUTE}`,
        count: 1,
        tagged: false,
        isNew: true,
      }),
    ]);
    const [fingerprint = ''] = await fingerprints();
    const record = await storedRecord(fingerprint);
    expect(record).toEqual({
      level: 'error',
      message: `[server] TypeError ${ROUTE}`,
      stack: FRAME,
      release: RELEASE,
      digest: '42',
      errId: 'e1',
      capturedAt: `${DAY}T12:00:00.000Z`,
    });
    expect(JSON.stringify(record)).not.toContain('secret@example.com');
  });

  it('counts a repeat of the same server error', async () => {
    await storeServer(exampleError());
    await storeServer(exampleError());

    const { totals } = await readDigestDay(DAY);

    expect(totals.map(({ count }) => count)).toEqual([2]);
  });

  it('keeps a client report of the same message and stack apart', async () => {
    const server = serverErrorReport(exampleError(), ROUTE, undefined);
    await storeServer(exampleError());

    await postClientReport({ message: server.message, stack: server.stack });

    const client = errorFingerprint(server);
    expect(await fingerprints()).toEqual([client, `srv-${client}`].sort());
  });

  it('ignores a source that a client report claims', async () => {
    await postClientReport({ message: '[server] Error /app/api/x/route', source: 'server' });

    const [fingerprint = ''] = await fingerprints();
    expect(fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(await storedRecord(fingerprint)).not.toHaveProperty('source');
  });

  it('throws when the write fails, so the caller decides', async () => {
    redis.failWith(new Error('redis down'));

    await expect(storeServer(exampleError())).rejects.toThrow('redis down');
  });
});

describe('markCapReached', () => {
  const at = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00.000Z`));
  const drop = (day: string) => markCapReached('server', day, 'e1');

  beforeEach(() => {
    redis.clearCalls();
  });

  it('writes the marker once for five drops of one day, per source', async () => {
    const day = '2026-12-10';
    at(day);

    await Promise.all([1, 2, 3, 4, 5].map(() => drop(day)));
    await markCapReached('client', day, 'e1');

    expect(redis.callsOf('incr').map(({ args }) => args[0])).toEqual([
      `errcapsrv:${day}`,
      `errcap:${day}`,
    ]);
  });

  it('tries a failed write again on the next drop, then stops', async () => {
    const day = '2026-12-11';
    at(day);
    redis.failCommand('incr', new Error('store down'));
    await drop(day);
    redis.recover();

    await drop(day);
    await drop(day);

    expect(await redis.get(`errcapsrv:${day}`)).toBe(1);
  });

  it('marks again on a new day', async () => {
    const [first, second] = ['2026-12-12', '2026-12-13'];
    for (const day of [first, first, second, second]) {
      at(day);
      await drop(day);
    }

    expect(await redis.get(`errcapsrv:${first}`)).toBe(1);
    expect(await redis.get(`errcapsrv:${second}`)).toBe(1);
  });
});
