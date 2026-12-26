// @vitest-environment node

import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import type { FakeRedis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

let redis: FakeRedis;
let logWarn: MockInstance;
let logError: MockInstance;
let RedisNotConfiguredError: typeof import('@/lib/redis/redis').RedisNotConfiguredError;

beforeEach(async () => {
  vi.resetModules();
  const { log } = await import('@/lib/log/log');
  logWarn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
  logError = vi.spyOn(log, 'error').mockImplementation(() => undefined);
  const redisModule = await import('@/lib/redis/redis');
  redis = redisModule.getRedis() as unknown as FakeRedis;
  RedisNotConfiguredError = redisModule.RedisNotConfiguredError;
  redis.recover();
  await redis.flushall();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const IP_HASH = 'hashed-ip';
const QUESTION = 'What does Erik build?';
const HOLDER = 'request-1';

const expectedKey = (ipHash: string, question: string) =>
  `ask:dedup:${ipHash}:${createHash('sha256').update(question).digest('hex').slice(0, 16)}`;

describe('checkIdenticalQuestion', () => {
  it('takes a 60 second lock keyed by the IP hash and a digest of the question', async () => {
    const { checkIdenticalQuestion } = await import('@/features/ask/server/dedup');

    expect(await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).toEqual({
      allowed: true,
      held: true,
    });
    const key = expectedKey(IP_HASH, QUESTION);
    expect(await redis.get(key)).toBe(HOLDER);
    expect(await redis.ttl(key)).toBe(60);
    expect(await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).toEqual({
      allowed: false,
      held: false,
    });
  });

  it('refuses when the lock is already held', async () => {
    await redis.set(expectedKey(IP_HASH, QUESTION), '1');
    const { checkIdenticalQuestion } = await import('@/features/ask/server/dedup');
    expect(await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).toEqual({
      allowed: false,
      held: false,
    });
  });

  it('keys a different question or a different client separately', async () => {
    const { checkIdenticalQuestion } = await import('@/features/ask/server/dedup');
    expect(await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).toEqual({
      allowed: true,
      held: true,
    });
    expect(await checkIdenticalQuestion(IP_HASH, 'Another question', HOLDER)).toEqual({
      allowed: true,
      held: true,
    });
    expect(await checkIdenticalQuestion('other-ip', QUESTION, HOLDER)).toEqual({
      allowed: true,
      held: true,
    });
    expect(
      await redis.exists(
        expectedKey(IP_HASH, QUESTION),
        expectedKey(IP_HASH, 'Another question'),
        expectedKey('other-ip', QUESTION),
      ),
    ).toBe(3);
  });

  it('never stores the question text in the key', async () => {
    const { checkIdenticalQuestion } = await import('@/features/ask/server/dedup');
    await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER);
    const stored = await redis.exists(expectedKey(IP_HASH, QUESTION));
    expect(stored).toBe(1);
    expect(expectedKey(IP_HASH, QUESTION)).not.toContain('Erik');
  });

  it('allows the question and logs when Redis fails', async () => {
    redis.failCommand('set', new Error('redis down'));
    const { checkIdenticalQuestion } = await import('@/features/ask/server/dedup');
    expect(await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).toEqual({
      allowed: true,
      held: false,
    });
    expect(logError).toHaveBeenCalledWith(
      'identical-question check failed, allowing',
      expect.any(Object),
    );
  });
});

describe('checkIdenticalQuestion without Redis configured', () => {
  it('allows the question and logs a warn, never an error', async () => {
    redis.failCommand('set', new RedisNotConfiguredError());
    const { checkIdenticalQuestion } = await import('@/features/ask/server/dedup');
    expect(await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).toEqual({
      allowed: true,
      held: false,
    });
    expect(logError).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledTimes(1);
  });
});

describe('releaseIdenticalQuestion', () => {
  it('logs a warn, never an error, when Redis is not configured', async () => {
    redis.failCommand('eval', new RedisNotConfiguredError());
    const { releaseIdenticalQuestion } = await import('@/features/ask/server/dedup');
    await releaseIdenticalQuestion(IP_HASH, QUESTION, HOLDER);
    expect(logError).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledTimes(1);
  });

  it('deletes the same key the check took', async () => {
    const { checkIdenticalQuestion, releaseIdenticalQuestion } = await import(
      '@/features/ask/server/dedup'
    );
    await checkIdenticalQuestion(IP_HASH, QUESTION, HOLDER);
    expect(await redis.exists(expectedKey(IP_HASH, QUESTION))).toBe(1);
    await releaseIdenticalQuestion(IP_HASH, QUESTION, HOLDER);
    expect(await redis.exists(expectedKey(IP_HASH, QUESTION))).toBe(0);
  });

  it('logs and resolves when Redis fails, leaving the lock to expire', async () => {
    redis.failCommand('eval', new Error('redis down'));
    const { releaseIdenticalQuestion } = await import('@/features/ask/server/dedup');
    await expect(releaseIdenticalQuestion(IP_HASH, QUESTION, HOLDER)).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith(
      'identical-question release failed, the lock expires on its own',
      expect.any(Object),
    );
  });
});
