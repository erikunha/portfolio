import { Redis, type Requester } from '@upstash/redis';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { EVAL_PUBLISH_ENV, EVAL_PUBLISH_VALUE } from '@/evals/ask/publish-gate';
import { publishAggregate, publishWithCredentials, readAggregate } from '@/evals/ask/redis-publish';
import * as redis from '@/lib/redis/redis';

const request = vi.fn(async (_req: { body?: unknown }) => ({ result: 'OK' }));
const client = new Redis({ request } as unknown as Requester);
let getRedis: MockInstance<typeof redis.getRedis>;

const ORIGINAL_ENV = { ...process.env };

type EnvKey =
  | 'UPSTASH_REDIS_REST_URL'
  | 'UPSTASH_REDIS_REST_TOKEN'
  | 'KV_REST_API_URL'
  | 'KV_REST_API_TOKEN'
  | typeof EVAL_PUBLISH_ENV;

function restoreEnv(key: EnvKey) {
  if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
  else process.env[key] = ORIGINAL_ENV[key];
}

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({ result: 'OK' });
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env[EVAL_PUBLISH_ENV];
  vi.spyOn(Redis, 'fromEnv').mockReturnValue(client);
  getRedis = vi.spyOn(redis, 'getRedis');
});

afterEach(() => {
  restoreEnv('UPSTASH_REDIS_REST_URL');
  restoreEnv('UPSTASH_REDIS_REST_TOKEN');
  restoreEnv('KV_REST_API_URL');
  restoreEnv('KV_REST_API_TOKEN');
  restoreEnv(EVAL_PUBLISH_ENV);
  vi.restoreAllMocks();
});

describe('lib/eval/redis-publish', () => {
  it('returns { published: false } and never calls Redis when env is unset', async () => {
    const r = await publishAggregate('ask:eval:latest', { ok: true });
    expect(r.published).toBe(false);
    expect(getRedis).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('calls getRedis().set(key, json) once when both credentials are present', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
    process.env[EVAL_PUBLISH_ENV] = EVAL_PUBLISH_VALUE;
    const aggregate = { a: 1 };
    const r = await publishAggregate('ask:eval:latest', aggregate);
    expect(r).toEqual({ published: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(getRedis).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ body: ['set', 'ask:eval:latest', JSON.stringify(aggregate)] }),
    );
  });

  it('catches a Redis throw and returns { published: false, error } (non-fatal)', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
    process.env[EVAL_PUBLISH_ENV] = EVAL_PUBLISH_VALUE;
    request.mockRejectedValueOnce(new Error('redis down'));
    const r = await publishAggregate('ask:eval:latest', { a: 1 });
    expect(r.published).toBe(false);
    expect(r.error).toContain('redis down');
  });

  it('does not publish with Upstash credentials when the opt-in flag is unset', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
    const r = await publishAggregate('ask:eval:latest', { a: 1 });
    expect(r.published).toBe(false);
    expect(r.skipped).toBeTruthy();
    expect(getRedis).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('does not publish with the Vercel-injected KV credentials when the opt-in flag is unset', async () => {
    process.env.KV_REST_API_URL = 'https://prod-redis.example';
    process.env.KV_REST_API_TOKEN = 'tok';
    const r = await publishAggregate('ask:eval:latest', { a: 1 });
    expect(r.published).toBe(false);
    expect(getRedis).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('does not publish when the flag is set but no credentials exist', async () => {
    process.env[EVAL_PUBLISH_ENV] = EVAL_PUBLISH_VALUE;
    const r = await publishAggregate('ask:eval:latest', { a: 1 });
    expect(r.published).toBe(false);
    expect(getRedis).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('restores the withheld credentials only while the publish runs and drops them after', async () => {
    process.env[EVAL_PUBLISH_ENV] = EVAL_PUBLISH_VALUE;
    const seenDuringSet: Array<string | undefined> = [];
    request.mockImplementationOnce(async () => {
      seenDuringSet.push(process.env.UPSTASH_REDIS_REST_URL);
      return { result: 'OK' };
    });
    const r = await publishWithCredentials(
      'ask:eval:latest',
      { a: 1 },
      { UPSTASH_REDIS_REST_URL: 'https://redis.example', UPSTASH_REDIS_REST_TOKEN: 'tok' },
    );
    expect(r).toEqual({ published: true });
    expect(seenDuringSet).toEqual(['https://redis.example']);
    expect(process.env.UPSTASH_REDIS_REST_URL).toBeUndefined();
    expect(process.env.UPSTASH_REDIS_REST_TOKEN).toBeUndefined();
  });

  it('drops the credentials again when the publish throws', async () => {
    process.env[EVAL_PUBLISH_ENV] = EVAL_PUBLISH_VALUE;
    request.mockRejectedValueOnce(new Error('redis down'));
    const r = await publishWithCredentials(
      'ask:eval:latest',
      { a: 1 },
      { UPSTASH_REDIS_REST_URL: 'https://redis.example', UPSTASH_REDIS_REST_TOKEN: 'tok' },
    );
    expect(r.error).toContain('redis down');
    expect(process.env.UPSTASH_REDIS_REST_URL).toBeUndefined();
  });
});

describe('readAggregate', () => {
  it('returns what the key holds', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'token-of-the-test';
    request.mockResolvedValueOnce({ result: { a: 1 } as unknown as string });
    expect(await readAggregate('city:snapshot')).toEqual({ value: { a: 1 } });
  });

  it('returns a redacted error, and reads nothing without credentials', async () => {
    expect(await readAggregate('city:snapshot')).toEqual({
      error: 'no Redis credentials are set',
    });
    expect(getRedis).not.toHaveBeenCalled();
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'token-of-the-test';
    request.mockRejectedValueOnce(new Error('refused token-of-the-test'));
    expect(await readAggregate('city:snapshot')).toEqual({ error: 'refused [redacted]' });
  });
});
