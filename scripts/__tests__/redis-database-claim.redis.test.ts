import { describe, expect, inject, it } from 'vitest';
import { claimDatabase } from '@/tests/redis/database-claim';
import { redisCommand } from '@/tests/redis/redis-bridge';

const url = inject('redisTestUrl');
const KEY = 'redis-database:owner';

describe('the database of a Redis test run', () => {
  it('is its own, so the flush of a second run leaves this run its data', async () => {
    await redisCommand(url, 'SET', KEY, 'mine');
    const second = await claimDatabase(url);

    await redisCommand(second.url, 'FLUSHDB');

    expect(second.url).not.toBe(url);
    expect(await redisCommand(url, 'GET', KEY)).toBe('mine');
    await redisCommand(url, 'DEL', KEY);
    await second.release();
  });
});
