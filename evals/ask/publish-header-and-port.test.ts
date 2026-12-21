import { Redis } from '@upstash/redis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EVAL_PUBLISH_ENV,
  EVAL_PUBLISH_VALUE,
  publishPreflightError,
} from '@/evals/ask/publish-gate';
import { publishAggregate } from '@/evals/ask/redis-publish';

const PUBLISHING = { [EVAL_PUBLISH_ENV]: EVAL_PUBLISH_VALUE };
const CLEAN_URL = 'https://redis-host.upstash.io';
const PORTED_URL = 'https://redis-host.example:8443';
const BARE_HOST = 'redis-host.example';
const TOKEN_VALUE = 'tok-secret-value';

describe('the preflight rejects a token an HTTP header cannot carry', () => {
  it.each([
    ['an internal newline', 'tok-secret\nvalue'],
    ['an internal space', 'tok-secret value'],
    ['a control character', 'tok-secret\u0007value'],
    ['a non-Latin-1 character', 'tok-secret-välue☃'],
  ])('rejects a token with %s, naming it but not printing it', (_case, token) => {
    const message = publishPreflightError(PUBLISHING, {
      UPSTASH_REDIS_REST_URL: CLEAN_URL,
      UPSTASH_REDIS_REST_TOKEN: token,
    });
    expect(message).toContain('UPSTASH_REDIS_REST_TOKEN');
    expect(message).not.toContain('tok-secret');
  });

  it('accepts a clean token', () => {
    expect(
      publishPreflightError(PUBLISHING, {
        UPSTASH_REDIS_REST_URL: CLEAN_URL,
        UPSTASH_REDIS_REST_TOKEN: TOKEN_VALUE,
      }),
    ).toBeNull();
  });
});

describe('a publish error never carries the bare hostname of a URL with a port', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('redacts the hostname without its port', async () => {
    vi.stubEnv(EVAL_PUBLISH_ENV, EVAL_PUBLISH_VALUE);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', PORTED_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', TOKEN_VALUE);
    vi.spyOn(Redis, 'fromEnv').mockReturnValue(
      new Redis({
        request: async () => {
          throw new Error(`getaddrinfo ENOTFOUND ${BARE_HOST}`);
        },
      }),
    );
    const result = await publishAggregate('key', { ok: true });
    expect(result.error).toContain('ENOTFOUND');
    expect(result.error).not.toContain(BARE_HOST);
  });
});
