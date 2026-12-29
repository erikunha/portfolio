import { Redis } from '@upstash/redis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVAL_PUBLISH_ENV, EVAL_PUBLISH_VALUE } from '@/evals/ask/publish-gate';
import { publishAggregate } from '@/evals/ask/redis-publish';

const SECRET_URL = 'https://redis-host.upstash.io';
const SECRET_HOST = 'redis-host.upstash.io';
const SECRET_TOKEN = 'tok-leaky-value-123';
const request = vi.fn<() => Promise<never>>();
const client = new Redis({ request });
let thrown = '';

async function publishError(onRequest?: () => void): Promise<string> {
  request.mockImplementationOnce(async () => {
    onRequest?.();
    throw new Error(thrown);
  });
  const result = await publishAggregate('key', { ok: true });
  expect(request).toHaveBeenCalledTimes(1);
  return result.error ?? '';
}

beforeEach(() => {
  request.mockReset();
  vi.spyOn(Redis, 'fromEnv').mockReturnValue(client);
  vi.stubEnv(EVAL_PUBLISH_ENV, EVAL_PUBLISH_VALUE);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', SECRET_URL);
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', SECRET_TOKEN);
  vi.stubEnv('KV_REST_API_URL', undefined);
  vi.stubEnv('KV_REST_API_TOKEN', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a failed publish redacts only the configured credentials', () => {
  it('redacts a host-only network error', async () => {
    thrown = `getaddrinfo ENOTFOUND ${SECRET_HOST}`;
    const error = await publishError();
    expect(error).not.toContain(SECRET_HOST);
    expect(error).toContain('getaddrinfo ENOTFOUND');
  });

  it('drops the command the store echoes, with the value in it', async () => {
    thrown = 'ERR max request size exceeded, command was: ["set","k","a stored value"]';
    expect(await publishError()).toBe('ERR max request size exceeded');
  });

  it('keeps a benign URL and its trailing comma', async () => {
    thrown = 'see https://upstash.com/docs, then retry';
    expect(await publishError()).toBe(thrown);
  });

  it('redacts a token embedded in a longer message', async () => {
    thrown = `rejected: Bearer ${SECRET_TOKEN}, retry later`;
    const error = await publishError();
    expect(error).not.toContain(SECRET_TOKEN);
    expect(error).toContain('retry later');
  });

  it('redacts the padded form of a value', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', `${SECRET_URL}\n`);
    thrown = `bad ${SECRET_URL}`;
    expect(await publishError()).not.toContain(SECRET_HOST);
  });

  it('redacts the KV pair as well', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', undefined);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', undefined);
    vi.stubEnv('KV_REST_API_URL', SECRET_URL);
    vi.stubEnv('KV_REST_API_TOKEN', SECRET_TOKEN);
    thrown = `bad ${SECRET_TOKEN} at ${SECRET_HOST}`;
    const error = await publishError();
    expect(error).not.toContain(SECRET_TOKEN);
    expect(error).not.toContain(SECRET_HOST);
  });

  it('does not mangle words when a value is very short', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'ed');
    thrown = 'connection refused';
    expect(await publishError()).toBe(thrown);
  });

  it('leaves the message unchanged when no credential is set', async () => {
    thrown = 'connection refused by https://example.com/x';
    expect(
      await publishError(() => {
        vi.stubEnv('UPSTASH_REDIS_REST_URL', undefined);
        vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', undefined);
      }),
    ).toBe(thrown);
  });
});
