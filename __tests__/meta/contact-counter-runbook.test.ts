import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

it('counts the runbook alert once until the documented removal', async () => {
  const { countContactGiveUps } = await import('@/features/contact/server/outbox');

  // behavioral-test-allow: the runbook supplies the Redis arguments for the counter check
  const guide = readFileSync('docs/handbook/review-merge-release.md', 'utf8');
  const [, key, score, member] =
    guide.match(/`ZADD\s+(\S+)\s+(<timestamp>|\d+)\s+(alert-test)`/) ?? [];
  const [, removalKey, removalMember] = guide.match(/`ZREM\s+(\S+)\s+(alert-test)`/) ?? [];
  if (!key || !score || !member || !removalKey || !removalMember) {
    throw new Error('Missing alert-test arguments in the runbook');
  }

  redis.recover();
  await redis.flushall();
  redis.clearCalls();

  await redis.zadd(key, { score: score === '<timestamp>' ? Date.now() : Number(score), member });
  expect(await countContactGiveUps()).toBe(1);

  await redis.zrem(removalKey, removalMember);
  expect(await countContactGiveUps()).toBe(0);
});
