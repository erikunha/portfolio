// @vitest-environment node

import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const lockKey = (ip: string, question: string) =>
  `ask:dedup:${ip}:${createHash('sha256').update(question).digest('hex').slice(0, 16)}`;

const IP = 'hashed-ip';
const QUESTION = 'What does Erik build?';
const HOLDER = 'request-1';

describe('identical-question lock', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
  });

  it('refuses the same question twice until the lock is released', async () => {
    const { checkIdenticalQuestion, releaseIdenticalQuestion } = await import(
      '@/features/ask/server/dedup'
    );
    expect(await checkIdenticalQuestion(IP, QUESTION, HOLDER)).toEqual({
      allowed: true,
      held: true,
    });
    expect(await checkIdenticalQuestion(IP, QUESTION, HOLDER)).toEqual({
      allowed: false,
      held: false,
    });

    await releaseIdenticalQuestion(IP, QUESTION, HOLDER);

    expect(
      await checkIdenticalQuestion(IP, QUESTION, HOLDER),
      'a question that was refused or failed before an answer must be askable again at once',
    ).toEqual({ allowed: true, held: true });
  });

  it('releases only the lock of that client and that question', async () => {
    const { checkIdenticalQuestion, releaseIdenticalQuestion } = await import(
      '@/features/ask/server/dedup'
    );
    await checkIdenticalQuestion(IP, QUESTION, HOLDER);
    await checkIdenticalQuestion(IP, 'another question', HOLDER);
    await checkIdenticalQuestion('other-ip', QUESTION, HOLDER);

    await releaseIdenticalQuestion(IP, QUESTION, HOLDER);

    expect(await redis.exists(lockKey(IP, QUESTION))).toBe(0);
    expect(await redis.exists(lockKey(IP, 'another question'))).toBe(1);
    expect(await redis.exists(lockKey('other-ip', QUESTION))).toBe(1);
  });

  it('carries on when Redis cannot delete the lock', async () => {
    redis.failCommand('eval', new Error('Redis unavailable'));
    const { releaseIdenticalQuestion } = await import('@/features/ask/server/dedup');
    await expect(releaseIdenticalQuestion(IP, QUESTION, HOLDER)).resolves.toBeUndefined();
  });
});
