import { describe, expect, it } from 'vitest';
import { readWeekRecords, VITALS_READ_PAGE, vitalsKey } from '@/features/measured/server/store';
import { FakeRedis } from '@/tests/support/fake-redis';

const WEEK = '2026-W51';

async function listOf(count: number): Promise<FakeRedis> {
  const redis = new FakeRedis();
  for (let index = 0; index < count; index += 1) await redis.lpush(vitalsKey(WEEK), index);
  return redis;
}

const newestFirst = (count: number) =>
  Array.from({ length: count }, (_, index) => count - 1 - index);

describe('readWeekRecords', () => {
  it.each([0, 1, VITALS_READ_PAGE, VITALS_READ_PAGE + 1, VITALS_READ_PAGE * 2])(
    'returns all %i records, newest first',
    async (count) => {
      expect(await readWeekRecords(await listOf(count), WEEK)).toEqual(newestFirst(count));
    },
  );

  it('never asks Redis for more than one page in a request', async () => {
    const redis = await listOf(VITALS_READ_PAGE * 2 + 1);
    await readWeekRecords(redis, WEEK);
    const sizes = redis.callsOf('lrange').map(({ args }) => Number(args[2]) - Number(args[1]) + 1);
    expect(sizes).toEqual([VITALS_READ_PAGE, VITALS_READ_PAGE, VITALS_READ_PAGE]);
  });

  it('neither repeats nor loses a record when a beacon lands between two pages', async () => {
    const count = VITALS_READ_PAGE + 1;
    const redis = await listOf(count);
    const read = redis.lrange.bind(redis);
    let landed = false;
    redis.lrange = async (key, start, stop) => {
      const page = await read(key, start, stop);
      if (!landed) await redis.lpush(vitalsKey(WEEK), count);
      landed = true;
      return page;
    };
    expect(await readWeekRecords(redis, WEEK)).toEqual(newestFirst(count + 1));
  });
});
