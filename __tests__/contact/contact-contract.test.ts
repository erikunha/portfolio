import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import {
  type CopyPath,
  SERVER_VECTORS,
  type ServerVector,
  SYNTHETIC_VISITOR,
  UUID_V4,
} from './contact-contract-vectors';

const redisSet = vi.fn();
const evalScript = vi.fn();
const zscore = vi.fn();
const send = vi.fn();
const limit = vi.fn();

const ADMISSION_KEY_COUNT = 3;
const ADMISSION_REPLY = { admitted: 1, full: 0 };
const DISCARD_REPLY = { discarded: 1 };
const PENDING_SCORE = '1792807200000';
const MESSAGE_TTL_SECONDS = 7_776_000;
const NOW = new Date('2026-12-12T10:00:00.000Z');

vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({ set: redisSet, eval: evalScript, zscore }),
}));
vi.mock('@/lib/server/client-ip', () => ({ getClientIp: () => '127.0.0.1' }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getContactLimit: vi.fn(() => ({ limit })),
  }),
);
vi.mock('@/lib/server/ip-hash', () => ({ hashIp: async () => 'hashed-ip' }));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());
vi.mock('resend', async () => (await import('../helpers/modules')).resendModule(send));

function arrange(upstream: ServerVector['upstream']) {
  redisSet.mockImplementation(async () => {
    if (upstream.save === 'fails') throw new Error('kv down');
    return 'OK';
  });
  send.mockImplementation(async () =>
    upstream.resend === 'accepts'
      ? { data: { id: 'accepted' }, error: null }
      : { data: null, error: { message: 'provider down' } },
  );
  evalScript.mockImplementation(async (_script: string, keys: string[]) => {
    if (keys.length === ADMISSION_KEY_COUNT) {
      if (upstream.admission === 'throws') throw new Error('redis down');
      return upstream.admission === 'full' ? ADMISSION_REPLY.full : ADMISSION_REPLY.admitted;
    }
    if (upstream.discard === 'throws') throw new Error('redis down');
    return DISCARD_REPLY.discarded;
  });
  zscore.mockImplementation(async () => {
    if (upstream.confirm === 'unreadable') throw new Error('redis down');
    return upstream.confirm === 'pending' ? PENDING_SCORE : null;
  });
  limit.mockResolvedValue({ success: upstream.allowed });
}

const bodyFor = (upstream: ServerVector['upstream']) =>
  upstream.body === 'valid' ? SYNTHETIC_VISITOR : { ...SYNTHETIC_VISITOR, email: 'not-an-email' };

async function post(upstream: ServerVector['upstream'], locale: string) {
  const { POST } = await import('@/app/api/contact/route');
  const res = await POST(
    new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [SITE_LOCALE_HEADER]: locale },
      body: JSON.stringify(bodyFor(upstream)),
    }),
  );
  return { res, json: (await res.clone().json()) as Record<string, unknown> };
}

const copyAt = (locale: 'en' | 'pt', path: CopyPath): string => {
  const [group, key] = path;
  return (contactContent[locale][group] as Record<string, string>)[key] as string;
};

const callsMade = () => ({
  save: redisSet.mock.calls.length,
  send: send.mock.calls.length,
  admission: evalScript.mock.calls.filter(([, keys]) => keys.length === ADMISSION_KEY_COUNT).length,
  confirm: zscore.mock.calls.length,
  discard: evalScript.mock.calls.filter(([, keys]) => keys.length !== ADMISSION_KEY_COUNT).length,
});

describe('the /api/contact protocol, one independent result per vector', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubEnv('RESEND_API_KEY', 'synthetic-key');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  describe.each(Object.values(SITE_LOCALE))('locale %s', (locale) => {
    it.each(SERVER_VECTORS)('$id: $name', async (vector) => {
      arrange(vector.upstream);

      const { res, json } = await post(vector.upstream, locale);

      expect(res.status).toBe(vector.status);
      expect(json.ok).toBe(vector.ok);
      expect(json.requestId).toMatch(UUID_V4);
      expect(res.headers.get('x-request-id')).toBe(json.requestId);
      const error = json.error as { code: string; message: string } | undefined;
      expect(error?.code ?? null).toBe(vector.code);
      if (vector.message) expect(error?.message).toBe(copyAt(locale, vector.message));
      expect(callsMade()).toEqual(vector.calls);
    });
  });

  it('stores the message under the id it answers with, with the 90 day lifetime', async () => {
    const [accepted] = SERVER_VECTORS;
    if (!accepted) throw new Error('no vectors');
    arrange(accepted.upstream);

    const { json } = await post(accepted.upstream, SITE_LOCALE.en);

    const [key, stored, options] = redisSet.mock.calls[0] ?? [];
    expect(key).toBe(`contact:msg:${json.requestId}`);
    expect(JSON.parse(stored)).toEqual({ ...SYNTHETIC_VISITOR, receivedAt: NOW.toISOString() });
    expect(options).toEqual({ ex: MESSAGE_TTL_SECONDS });
    expect(send.mock.calls[0]?.[0].text).toContain(`Ref: ${json.requestId}`);
  });

  it('gives every attempt its own id', async () => {
    const [accepted] = SERVER_VECTORS;
    if (!accepted) throw new Error('no vectors');
    arrange(accepted.upstream);

    const first = await post(accepted.upstream, SITE_LOCALE.en);
    const second = await post(accepted.upstream, SITE_LOCALE.en);

    expect(first.json.requestId).toMatch(UUID_V4);
    expect(second.json.requestId).toMatch(UUID_V4);
    expect(second.json.requestId).not.toBe(first.json.requestId);
  });

  it('answers in English for a locale header the site does not serve', async () => {
    const storage = SERVER_VECTORS.find((vector) => vector.id === 'storage_unavailable');
    if (!storage) throw new Error('no storage vector');
    arrange(storage.upstream);

    const { json } = await post(storage.upstream, 'fr');

    expect((json.error as { message: string }).message).toBe(
      contactContent.en.errors.storageUnavailable,
    );
  });

  it('refuses a body that is not JSON before storage and delivery', async () => {
    const [accepted] = SERVER_VECTORS;
    if (!accepted) throw new Error('no vectors');
    arrange(accepted.upstream);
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
