import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import {
  type CopyPath,
  MESSAGE_UUID,
  REQUEST_UUID,
  SERVER_VECTORS,
  type ServerVector,
  SYNTHETIC_VISITOR,
} from '@/tests/support/contact-contract-vectors';
import {
  fakeRedisModule,
  type RedisCall,
  sharedFakeRedis as redis,
} from '@/tests/support/fake-redis';

const send = vi.fn();

const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const MESSAGE_TTL_SECONDS = 7_776_000;
const NOW = new Date('2026-12-12T10:00:00.000Z');
const CLIENT_IP = '192.0.2.1';
const REQUEUE_CAP = '0';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

async function arrange(upstream: ServerVector['upstream']) {
  if (!upstream.allowed) {
    const { getContactLimit } = await import('@/lib/rate-limit/rate-limit');
    const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
    const identifier = await clientRateLimitKey({
      headers: new Headers({ 'x-forwarded-for': CLIENT_IP }),
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await getContactLimit().limit(identifier);
      expect(result.success).toBe(true);
    }
  }
  if (upstream.save === 'fails') redis.failCommand('set', new Error('kv down'));
  if (upstream.admission === 'full') {
    const { CONTACT_OUTBOX_MAX } = await import('@/features/contact/server/outbox');
    for (let index = 0; index < CONTACT_OUTBOX_MAX; index++) {
      await redis.zadd(OUTBOX_KEY, { score: NOW.getTime(), member: `pending-${index}` });
    }
  }
  send.mockImplementation(async () => {
    if (upstream.resend === 'accepts') return { data: { id: 'accepted' }, error: null };
    if (upstream.admission === 'throws') {
      if (upstream.confirm === 'pending') {
        const evaluate = redis.eval.bind(redis);
        vi.spyOn(redis, 'eval').mockImplementationOnce(async (...args) => {
          await evaluate(...args);
          throw new Error('redis response lost');
        });
      } else {
        redis.failCommand('eval', new Error('redis down'));
      }
    }
    if (upstream.discard === 'throws') {
      const evaluate = redis.eval.bind(redis);
      vi.spyOn(redis, 'eval').mockImplementation(async (...args) => {
        if (isOutboxScript(args[1], false)) {
          redis.failCommand('eval', new Error('redis down'));
        }
        return evaluate(...args);
      });
    }
    return { data: null, error: { message: 'provider down' } };
  });
  redis.clearCalls();
}

const bodyFor = (upstream: ServerVector['upstream']) =>
  upstream.body === 'valid' ? SYNTHETIC_VISITOR : { ...SYNTHETIC_VISITOR, email: 'not-an-email' };

async function post(upstream: ServerVector['upstream'], locale: string) {
  const { POST } = await import('@/app/api/contact/route');
  const res = await POST(
    new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [SITE_LOCALE_HEADER]: locale,
        'x-forwarded-for': CLIENT_IP,
      },
      body: JSON.stringify(bodyFor(upstream)),
    }),
  );
  return { res, json: (await res.clone().json()) as Record<string, unknown> };
}

const copyAt = (locale: 'en' | 'pt', path: CopyPath): string => {
  const [group, key] = path;
  return (contactContent[locale][group] as Record<string, string>)[key] as string;
};

const isOutboxScript = (keys: unknown, admission: boolean) => {
  const [first, second] = keys as string[];
  return first === OUTBOX_KEY && (second === ATTEMPTS_KEY) === admission;
};

const outboxEvaluations = (admission: boolean) =>
  redis.callsOf('eval').filter(({ args }) => isOutboxScript(args[1], admission));

const isRequeue = ({ args }: RedisCall) => (args[2] as string[])[2] === REQUEUE_CAP;

const callsMade = () => ({
  save: redis.callsOf('set').filter(({ args }) => String(args[0]).startsWith('contact:msg:'))
    .length,
  send: send.mock.calls.length,
  admission: outboxEvaluations(true).filter((call) => !isRequeue(call)).length,
  confirm: outboxEvaluations(true).filter(isRequeue).length,
  discard: outboxEvaluations(false).length,
});

describe('the /api/contact protocol, one independent result per vector', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
    vi.stubEnv('DEPLOY_SALT', 'synthetic-contact-salt');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe.each(Object.values(SITE_LOCALE))('locale %s', (locale) => {
    it.each(SERVER_VECTORS)('$id: $name', async (vector) => {
      await arrange(vector.upstream);

      const { res, json } = await post(vector.upstream, locale);

      expect(res.status).toBe(vector.status);
      expect(json.ok).toBe(vector.ok);
      expect(json.requestId).toMatch(vector.calls.save > 0 ? MESSAGE_UUID : REQUEST_UUID);
      expect(res.headers.get('x-request-id')).toBe(json.requestId);
      const error = json.error as { code: string; message: string } | undefined;
      expect(error?.code ?? null).toBe(vector.code);
      if (vector.message) expect(error?.message).toBe(copyAt(locale, vector.message));
      expect(callsMade()).toEqual(vector.calls);

      redis.recover();
      const id = String(json.requestId);
      const retained =
        vector.upstream.save === 'stored' &&
        (vector.ok || vector.status === 202 || vector.upstream.confirm === 'unreadable');
      expect(await redis.get(`contact:msg:${id}`)).toEqual(
        retained ? { ...SYNTHETIC_VISITOR, receivedAt: NOW.toISOString() } : null,
      );
      const queuedAt = NOW.getTime() + (vector.upstream.confirm === 'pending' ? 1 : 0);
      expect(await redis.zscore(OUTBOX_KEY, id)).toBe(vector.status === 202 ? queuedAt : null);
    });
  });

  it('stores the message under the id it answers with, with the 90 day lifetime', async () => {
    const [accepted] = SERVER_VECTORS;
    if (!accepted) throw new Error('no vectors');
    await arrange(accepted.upstream);

    const { json } = await post(accepted.upstream, SITE_LOCALE.en);

    const [key, stored, options] = redis.callsOf('set')[0]?.args ?? [];
    expect(key).toBe(`contact:msg:${json.requestId}`);
    expect(JSON.parse(String(stored))).toEqual({
      ...SYNTHETIC_VISITOR,
      receivedAt: NOW.toISOString(),
    });
    expect(options).toEqual({ ex: MESSAGE_TTL_SECONDS });
    expect(await redis.get(String(key))).toEqual({
      ...SYNTHETIC_VISITOR,
      receivedAt: NOW.toISOString(),
    });
    expect(await redis.ttl(String(key))).toBe(MESSAGE_TTL_SECONDS);
    expect(send.mock.calls[0]?.[0].text).toContain(`Ref: ${json.requestId}`);
  });

  it('gives one message one id, however often it is sent', async () => {
    const [accepted] = SERVER_VECTORS;
    if (!accepted) throw new Error('no vectors');
    await arrange(accepted.upstream);

    const first = await post(accepted.upstream, SITE_LOCALE.en);
    const second = await post(accepted.upstream, SITE_LOCALE.en);

    expect(first.json.requestId).toMatch(MESSAGE_UUID);
    expect(second.json.requestId).toBe(first.json.requestId);
  });

  it('answers in English for a locale header the site does not serve', async () => {
    const storage = SERVER_VECTORS.find((vector) => vector.id === 'storage_unavailable');
    if (!storage) throw new Error('no storage vector');
    await arrange(storage.upstream);

    const { json } = await post(storage.upstream, 'fr');

    expect((json.error as { message: string }).message).toBe(
      contactContent.en.errors.storageUnavailable,
    );
  });

  it('refuses a body that is not JSON before storage and delivery', async () => {
    const [accepted] = SERVER_VECTORS;
    if (!accepted) throw new Error('no vectors');
    await arrange(accepted.upstream);
    const { POST } = await import('@/app/api/contact/route');

    const res = await POST(
      new NextRequest('http://localhost/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"name": ',
      }),
    );

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('invalid_json');
    expect(callsMade()).toEqual({ save: 0, send: 0, admission: 0, confirm: 0, discard: 0 });
  });
});
