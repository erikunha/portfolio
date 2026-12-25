import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { RETRY_AFTER_HEADER, SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const DAILY_LIMIT = 10;
const WINDOW_LIMIT = 3;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SECOND_MS = 1000;
const DAY_START = new Date('2026-12-12T00:00:00.000Z').getTime();
const DAY_END = DAY_START + DAY_MS;
const START = DAY_START + HOUR_MS;
const CONTACT_TIMEOUT_MS = 1_000;
const DAILY_PREFIX = 'rl:contact:day:';
const SCRIPT_COMMANDS = ['evalsha', 'eval'] as const;
const send = vi.fn();

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

let clients = 0;
let clientIp: string;
let caller: RateLimitIdentifier;
let logs: LogSpy;

async function post(ip = clientIp) {
  const { POST } = await import('@/app/api/contact/route');
  return POST(
    new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': ip,
        [SITE_LOCALE_HEADER]: SITE_LOCALE.pt,
      },
      body: JSON.stringify({
        name: 'Visitor',
        email: 'visitor@example.com',
        message: 'A private contact message.',
      }),
    }),
  );
}

async function sendHourly(count: number, from = START) {
  const statuses: number[] = [];
  for (let index = 0; index < count; index += 1) {
    vi.setSystemTime(from + index * HOUR_MS);
    statuses.push((await post()).status);
  }
  return statuses;
}

async function expectRefused(response: Response, retryAfterMs: number) {
  expect(response.status).toBe(429);
  const body = await response.json();
  expect(body.error).toEqual({
    code: 'rate_limited',
    message: contactContent[SITE_LOCALE.pt].errors.rateLimited,
  });
  expect(response.headers.get(RETRY_AFTER_HEADER)).toBe(String(retryAfterMs / SECOND_MS));
}

const accepted = (count: number) => Array.from({ length: count }, () => 200);

beforeEach(async () => {
  clients += 1;
  clientIp = `192.0.2.${clients}`;
  caller = `hashed-caller-${clients}` as RateLimitIdentifier;
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
  send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
  logs = spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('contact daily limit', () => {
  it('refuses the 11th message until the 24 hour window ends', async () => {
    expect(await sendHourly(DAILY_LIMIT)).toEqual(accepted(DAILY_LIMIT));
    const eleventhAt = START + DAILY_LIMIT * HOUR_MS;
    vi.setSystemTime(eleventhAt);

    await expectRefused(await post(), DAY_END - eleventhAt);

    expect(send).toHaveBeenCalledTimes(DAILY_LIMIT);
    expect((await post('198.51.100.7')).status).toBe(200);
    vi.setSystemTime(DAY_END + 1);
    expect((await post()).status).toBe(200);
  });

  it('does not count a message the 10 minute window refused', async () => {
    for (let index = 0; index < WINDOW_LIMIT; index += 1) expect((await post()).status).toBe(200);
    for (let index = 0; index < DAILY_LIMIT; index += 1) expect((await post()).status).toBe(429);

    const rest = DAILY_LIMIT - WINDOW_LIMIT;

    expect(await sendHourly(rest, START + HOUR_MS)).toEqual(accepted(rest));
    vi.setSystemTime(DAY_END - HOUR_MS);
    await expectRefused(await post(), HOUR_MS);
  });

  it('admits only the remaining message among concurrent ones', async () => {
    await sendHourly(DAILY_LIMIT - 1);
    vi.setSystemTime(START + DAILY_LIMIT * HOUR_MS);

    const statuses = await Promise.all([post(), post(), post()]);

    expect(statuses.map((response) => response.status).sort()).toEqual([200, 429, 429]);
  });
});

function breakStore(apply: (command: string) => void) {
  for (const command of SCRIPT_COMMANDS) apply(command);
}

const failStore = () => breakStore((command) => redis.failCommand(command, new Error('ERR down')));

function breakDailyCounter(answer: () => Promise<never>) {
  for (const command of SCRIPT_COMMANDS) {
    const real = redis[command].bind(redis);
    vi.spyOn(redis, command).mockImplementation((script, keys, args) =>
      keys[0]?.startsWith(DAILY_PREFIX) ? answer() : real(script, keys, args),
    );
  }
}

const OUTAGES = [
  { outage: 'the store throws', break: failStore, waitMs: 0, cause: 'Error' },
  {
    outage: 'the store times out',
    break: () => breakStore((command) => redis.hangCommand(command)),
    waitMs: CONTACT_TIMEOUT_MS,
    cause: 'timeout',
  },
  {
    outage: 'only the daily counter throws',
    break: () => breakDailyCounter(() => Promise.reject(new Error('ERR down'))),
    waitMs: 0,
    cause: 'Error',
  },
  {
    outage: 'only the daily counter times out',
    break: () => breakDailyCounter(() => new Promise<never>(() => undefined)),
    waitMs: CONTACT_TIMEOUT_MS,
    cause: 'timeout',
  },
] as const;

async function contactLimit() {
  const { getContactLimit } = await import('@/lib/rate-limit/rate-limit');
  return getContactLimit();
}

async function settle<T>(pending: Promise<T>, waitMs: number): Promise<T> {
  const [result] = await Promise.all([pending, vi.advanceTimersByTimeAsync(waitMs)]);
  return result;
}

describe('contact daily limit during an outage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
  });

  it.each(OUTAGES)('still refuses the 11th message when $outage', async (outage) => {
    outage.break();
    const limiter = await contactLimit();
    for (let index = 0; index < DAILY_LIMIT; index += 1) {
      vi.setSystemTime(START + index * HOUR_MS);
      expect((await settle(limiter.limit(caller), outage.waitMs)).success).toBe(true);
    }
    vi.setSystemTime(START + DAILY_LIMIT * HOUR_MS);

    const refused = await settle(limiter.limit(caller), outage.waitMs);

    expect(refused.success).toBe(false);
    expect(refused.reset).toBe(START + outage.waitMs + DAY_MS);
    expect(logs.error).toHaveBeenCalledWith(
      'rate-limit shared store unavailable, using in-memory fallback',
      { limiter: 'contact', cause: outage.cause },
    );
  });

  it('gives up on a silent daily counter after one second', async () => {
    breakDailyCounter(() => new Promise<never>(() => undefined));
    const limiter = await contactLimit();
    let decided = false;
    void limiter.limit(caller).then(() => {
      decided = true;
    });

    await vi.advanceTimersByTimeAsync(CONTACT_TIMEOUT_MS - 1);
    expect(decided).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(decided).toBe(true);
  });

  it('does not count a message the 10 minute window refused', async () => {
    failStore();
    const limiter = await contactLimit();
    for (let index = 0; index < DAILY_LIMIT; index += 1) {
      expect((await limiter.limit(caller)).success).toBe(index < WINDOW_LIMIT);
    }

    for (let index = WINDOW_LIMIT; index < DAILY_LIMIT; index += 1) {
      vi.setSystemTime(START + index * HOUR_MS);
      expect((await limiter.limit(caller)).success).toBe(true);
    }
  });
});
