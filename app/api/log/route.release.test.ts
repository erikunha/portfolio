import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const DAY = '2026-12-03';

const RELEASE = 'a1b2c3d4e5f6';
const DIGEST = '2918476530';
const KEY_PARTS = 4;
const MAX_USER_AGENT_CHARS = 500;

describe('/api/log release context', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${DAY}T12:00:00Z`));
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function post(
    extra: Record<string, unknown>,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const { POST } = await import('@/app/api/log/route');
    return POST(
      new NextRequest('http://localhost/api/log', {
        method: 'POST',
        body: JSON.stringify({ level: 'error', message: 'boom', ...extra }),
        headers: { 'Content-Type': 'application/json', ...headers },
      }),
    );
  }

  async function storedKey(): Promise<string> {
    const members = await redis.smembers(`errday:${DAY}`);
    expect(members).toHaveLength(1);
    const [release, fingerprint] = String(members[0]).split(':');
    const key = `err:${release}:${DAY}:${fingerprint}`;
    expect(await redis.exists(key)).toBe(1);
    return key;
  }

  async function storedRecord(): Promise<Record<string, unknown>> {
    const record = await redis.get(await storedKey());
    expect(record).not.toBeNull();
    return record as Record<string, unknown>;
  }

  it('stores the release, motion, viewport and digest on the record', async () => {
    const res = await post({
      release: RELEASE,
      motion: 'reduce',
      vw: 390,
      digest: DIGEST,
    });
    expect(res.status).toBe(200);
    expect(await storedRecord()).toMatchObject({
      release: RELEASE,
      motion: 'reduce',
      vw: 390,
      digest: DIGEST,
    });
  });

  it('keys the record by release so one deploy can be listed with SCAN err:<release>:*', async () => {
    await post({ release: RELEASE });
    const parts = (await storedKey()).split(':');
    expect(parts).toHaveLength(KEY_PARTS);
    expect(parts[0]).toBe('err');
    expect(parts[1]).toBe(RELEASE);
  });

  it('files a report with no release under one fixed segment, keeping the key shape', async () => {
    await post({});
    const parts = (await storedKey()).split(':');
    expect(parts).toHaveLength(KEY_PARTS);
    expect(parts[1]).toBe('unknown');
  });

  it.each([
    ['negative', -1],
    ['fractional', 390.5],
    ['absurd', 1_000_000],
    ['not a number', '390'],
  ])('refuses a %s viewport width', async (_name, vw) => {
    const res = await post({ vw });
    expect(res.status).toBe(400);
    expect(await redis.smembers(`errday:${DAY}`)).toEqual([]);
  });

  it.each([
    ['https://erikunha.dev/pt/cv', 'pt-BR'],
    ['https://erikunha.dev/pt', 'pt-BR'],
    ['https://erikunha.dev/links/en', 'en-US'],
    ['https://erikunha.dev/', 'en-US'],
  ])('derives the language of %s from its path: %s', async (url, lang) => {
    await post({ url });
    expect(await storedRecord()).toMatchObject({ lang });
  });

  it.each([
    ['a missing url', {}],
    ['an empty url', { url: '' }],
    ['an unparsable url', { url: 'not a url' }],
  ])('records no language for %s', async (_name, extra) => {
    const res = await post(extra);
    expect(res.status).toBe(200);
    expect('lang' in (await storedRecord())).toBe(false);
  });

  it('ignores a language the client sends, since the path decides it', async () => {
    await post({ url: 'https://erikunha.dev/pt', lang: 'xx' });
    expect(await storedRecord()).toMatchObject({ lang: 'pt-BR' });
  });

  it('takes the user agent from the request header', async () => {
    await post({}, { 'User-Agent': 'jsdom-test-agent' });
    expect(await storedRecord()).toMatchObject({ userAgent: 'jsdom-test-agent' });
  });

  it('cuts the user agent to 500 characters', async () => {
    await post({}, { 'User-Agent': 'u'.repeat(900) });
    expect(String((await storedRecord()).userAgent)).toHaveLength(MAX_USER_AGENT_CHARS);
  });

  it('ignores a user agent the client sends in the body', async () => {
    await post({ userAgent: 'spoofed' }, { 'User-Agent': 'real-agent' });
    expect(await storedRecord()).toMatchObject({ userAgent: 'real-agent' });
  });

  it('records no user agent when the request has none', async () => {
    await post({ userAgent: 'spoofed' }, { 'User-Agent': '' });
    expect('userAgent' in (await storedRecord())).toBe(false);
  });
});
