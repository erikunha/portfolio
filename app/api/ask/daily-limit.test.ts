import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';
import { RETRY_AFTER_HEADER } from '@/lib/http/stream-protocol';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const DAILY_LIMIT = 20;
const HOURLY_LIMIT = 8;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SECOND_MS = 1000;
const DAY_START = new Date('2026-12-12T00:00:00.000Z').getTime();
const DAY_END = DAY_START + DAY_MS;
const START = DAY_START + HOUR_MS;
const SCRIPT_COMMANDS = ['evalsha', 'eval'] as const;
const PASSED_THE_LIMIT = 400;
const REFUSED = 429;

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

let clients = 0;
let clientIp: string;
let logs: LogSpy;

async function ask(ip = clientIp): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  return POST(askRequest({}, { headers: { 'x-forwarded-for': ip } }));
}

async function askAt(times: readonly number[]): Promise<number[]> {
  const statuses: number[] = [];
  for (const time of times) {
    vi.setSystemTime(time);
    statuses.push((await ask()).status);
  }
  return statuses;
}

const hourly = (count: number, from: number) =>
  Array.from({ length: count }, (_, index) => from + index * HOUR_MS);
const passed = (count: number) => Array.from({ length: count }, () => PASSED_THE_LIMIT);

function expectRefused(response: Response, retryAfterMs: number) {
  expect(response.status).toBe(REFUSED);
  expect(response.headers.get(RETRY_AFTER_HEADER)).toBe(String(retryAfterMs / SECOND_MS));
}

const refusalWrites = () => redis.callsOf('incr').length;
const afterResponseTasks = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(async () => {
  clients += 1;
  clientIp = `192.0.2.${clients}`;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  logs = spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('/api/ask daily limit', () => {
  it('refuses the 21st question until the 24 hour window ends', async () => {
    expect(await askAt(hourly(DAILY_LIMIT, START))).toEqual(passed(DAILY_LIMIT));
    const refusedAt = START + DAILY_LIMIT * HOUR_MS;
    vi.setSystemTime(refusedAt);

    expectRefused(await ask(), DAY_END - refusedAt);
    expectRefused(await ask(), DAY_END - refusedAt);
    await afterResponseTasks();

    expect(refusalWrites()).toBe(1);
    expect((await ask('198.51.100.7')).status).toBe(PASSED_THE_LIMIT);
    vi.setSystemTime(DAY_END + 1);
    expect((await ask()).status).toBe(PASSED_THE_LIMIT);
  });

  it('does not count a question the hourly limit refused', async () => {
    const burst = Array.from({ length: DAILY_LIMIT + HOURLY_LIMIT }, () => START);
    const statuses = await askAt(burst);
    expect(statuses.filter((status) => status === PASSED_THE_LIMIT)).toHaveLength(HOURLY_LIMIT);

    const rest = DAILY_LIMIT - HOURLY_LIMIT;

    expect(await askAt(hourly(rest, START + 2 * HOUR_MS))).toEqual(passed(rest));
    vi.setSystemTime(DAY_END - HOUR_MS);
    expectRefused(await ask(), HOUR_MS);
  });

  it('still refuses the 21st question when the shared store is down', async () => {
    for (const command of SCRIPT_COMMANDS) redis.failCommand(command, new Error('ERR down'));
    expect(await askAt(hourly(DAILY_LIMIT, START))).toEqual(passed(DAILY_LIMIT));
    const refusedAt = START + DAILY_LIMIT * HOUR_MS;
    vi.setSystemTime(refusedAt);

    expectRefused(await ask(), START + DAY_MS - refusedAt);
    expect(logs.error).toHaveBeenCalledWith(
      'rate-limit shared store unavailable, using in-memory fallback',
      { limiter: 'ask', cause: 'Error' },
    );
  });
});
