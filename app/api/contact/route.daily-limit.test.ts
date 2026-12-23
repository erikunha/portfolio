import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { RETRY_AFTER_HEADER, SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const DAILY_LIMIT = 10;
const WINDOW_LIMIT = 3;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SECOND_MS = 1000;
const DAY_START = new Date('2026-12-12T00:00:00.000Z').getTime();
const DAY_END = DAY_START + DAY_MS;
const START = DAY_START + HOUR_MS;
const send = vi.fn();

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

async function post(ip = '192.0.2.1') {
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
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  redis.recover();
  await redis.flushall();
  send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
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
