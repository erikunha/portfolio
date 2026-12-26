import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { privacyContent } from '@/content/privacy';
import { SITE_LOCALE } from '@/content/site-locale';
import { HOURS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));

const T0 = Date.parse('2026-10-24T02:00:00.000Z');
const RETENTION_MS = 90 * HOURS_PER_DAY * MS_PER_HOUR;
const MSG_ID = 'msg-1';
const GAVE_UP_KEY = 'contact:outbox:gave-up';

const payload = {
  name: 'Ada',
  email: 'ada@example.com',
  message: 'hello',
  receivedAt: '2026-10-24T02:00:00.000Z',
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
});

afterEach(() => vi.useRealTimers());

describe('a message that is saved again near the end of its first 90 days', () => {
  it('still has its record when the retry runs after the first deadline', async () => {
    const { getContactMessage, saveContactMessage } = await import('./outbox');
    await saveContactMessage(MSG_ID, payload);
    vi.setSystemTime(T0 + RETENTION_MS - MS_PER_MINUTE);

    await saveContactMessage(MSG_ID, payload);
    vi.setSystemTime(T0 + RETENTION_MS + MS_PER_HOUR);

    expect(await getContactMessage(MSG_ID)).toEqual(payload);
    expect(await redis.ttl(`contact:msg:${MSG_ID}`)).toBeGreaterThan(
      (RETENTION_MS - 2 * MS_PER_HOUR) / MS_PER_SECOND,
    );
  });

  it.each([
    {
      locale: SITE_LOCALE.en,
      restart: 'If you send the same message again, that period starts again.',
    },
    {
      locale: SITE_LOCALE.pt,
      restart: 'Se você enviar a mesma mensagem de novo, o prazo recomeça.',
    },
  ])('is described on the privacy page ($locale)', ({ locale, restart }) => {
    const contact = privacyContent[locale].sections.find((section) => section.id === 'contact');

    expect(contact?.body.join('')).toContain(restart);
  });
});

describe('the give-up count', () => {
  it('leaves out and removes a mark that reached 90 days with no later give-up', async () => {
    const { countContactGiveUps } = await import('./outbox');
    await redis.zadd(GAVE_UP_KEY, { score: T0, member: MSG_ID });
    vi.setSystemTime(T0 + RETENTION_MS);

    expect(await countContactGiveUps()).toBe(0);
    expect(await redis.zscore(GAVE_UP_KEY, MSG_ID)).toBeNull();
  });
});
