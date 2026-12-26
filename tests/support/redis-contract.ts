import { Ratelimit } from '@upstash/ratelimit';
import { beforeEach, describe, expect, it } from 'vitest';

export type ExpireOption = 'NX' | 'XX' | 'GT' | 'LT';

export interface SetOptions {
  nx?: boolean;
  xx?: boolean;
  ex?: number;
  px?: number;
}

export interface ScoreMember {
  score: number;
  member: unknown;
}

export interface SscanOptions {
  match?: string;
  count?: number;
}

export interface RedisPipelineCommands {
  incr(key: string): unknown;
  expire(key: string, seconds: number, option?: ExpireOption): unknown;
  set(key: string, value: unknown, options?: SetOptions): unknown;
  zrem(key: string, ...members: unknown[]): unknown;
  zremrangebyscore(key: string, min: number, max: number): unknown;
  hdel(key: string, ...fields: string[]): unknown;
  lpush(key: string, ...values: unknown[]): unknown;
  ltrim(key: string, start: number, stop: number): unknown;
  exec(): Promise<unknown[]>;
}

export interface RedisCommands {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: SetOptions): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  exists(...keys: string[]): Promise<number>;
  incr(key: string): Promise<number>;
  incrby(key: string, by: number): Promise<number>;
  decrby(key: string, by: number): Promise<number>;
  expire(key: string, seconds: number, option?: ExpireOption): Promise<0 | 1>;
  ttl(key: string): Promise<number>;
  hincrby(key: string, field: string, by: number): Promise<number>;
  hset(key: string, fields: Record<string, unknown>): Promise<number>;
  hgetall(key: string): Promise<Record<string, unknown> | null>;
  sadd(key: string, member: unknown, ...members: unknown[]): Promise<number>;
  srem(key: string, ...members: unknown[]): Promise<number>;
  smembers(key: string): Promise<unknown[]>;
  ping(): Promise<string>;
  mget(...keys: string[]): Promise<unknown[]>;
  hget(key: string, field: string): Promise<unknown>;
  hdel(key: string, ...fields: string[]): Promise<number>;
  sscan(
    key: string,
    cursor: number | string,
    options?: SscanOptions,
  ): Promise<[number | string, unknown[]]>;
  zadd(key: string, first: ScoreMember, ...rest: ScoreMember[]): Promise<number | null>;
  zrem(key: string, ...members: unknown[]): Promise<number>;
  zremrangebyscore(key: string, min: number, max: number): Promise<number>;
  zscore(key: string, member: unknown): Promise<number | null>;
  zrange(key: string, start: number, stop: number): Promise<unknown[]>;
  lpush(key: string, ...values: unknown[]): Promise<number>;
  lrange(key: string, start: number, stop: number): Promise<unknown[]>;
  ltrim(key: string, start: number, stop: number): Promise<string>;
  eval(script: string, keys: string[], args: unknown[]): Promise<unknown>;
  pipeline(): RedisPipelineCommands;
  multi(): RedisPipelineCommands;
}

export interface RedisUnderTest {
  client: RedisCommands;
  flush: () => Promise<void>;
}

const MINUTE_S = 60;
const HOUR_S = 3600;
const NO_KEY = -2;
const NO_EXPIRY = -1;

export function describeRedisContract(name: string, connect: () => Promise<RedisUnderTest>): void {
  describe(`the Redis contract: ${name}`, () => {
    let redis: RedisCommands;

    beforeEach(async () => {
      const target = await connect();
      await target.flush();
      redis = target.client;
    });

    it('round-trips a string and a JSON value, and reads a missing key as null', async () => {
      await redis.set('text', 'plain');
      await redis.set('json', { count: 2, tags: ['a'] });
      expect(await redis.get('text')).toBe('plain');
      expect(await redis.get('json')).toEqual({ count: 2, tags: ['a'] });
      expect(await redis.get('missing')).toBeNull();
    });

    it('keeps the first value of a set with nx and reports the refusal as null', async () => {
      expect(await redis.set('lock', 'first', { nx: true, ex: MINUTE_S })).toBe('OK');
      expect(await redis.set('lock', 'second', { nx: true, ex: MINUTE_S })).toBeNull();
      expect(await redis.get('lock')).toBe('first');
    });

    it('counts from zero with incr, incrby and decrby', async () => {
      expect(await redis.incr('n')).toBe(1);
      expect(await redis.incrby('n', 5)).toBe(6);
      expect(await redis.decrby('n', 2)).toBe(4);
      expect(await redis.get('n')).toBe(4);
    });

    it('sets a TTL once with NX and reports missing and persistent keys apart', async () => {
      await redis.incr('day');
      expect(await redis.ttl('day')).toBe(NO_EXPIRY);
      expect(await redis.expire('day', MINUTE_S, 'NX')).toBe(1);
      expect(await redis.expire('day', HOUR_S, 'NX')).toBe(0);
      const ttl = await redis.ttl('day');
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(MINUTE_S);
      expect(await redis.ttl('missing')).toBe(NO_KEY);
      expect(await redis.expire('missing', MINUTE_S)).toBe(0);
    });

    it('deletes and counts existing keys only', async () => {
      await redis.set('a', '1');
      await redis.set('b', '2');
      expect(await redis.exists('a', 'b', 'c')).toBe(2);
      expect(await redis.del('a', 'c')).toBe(1);
      expect(await redis.exists('a', 'b')).toBe(1);
    });

    it('counts hash fields and reads a missing hash as null', async () => {
      expect(await redis.hincrby('h', 'ok', 1)).toBe(1);
      expect(await redis.hincrby('h', 'ok', 2)).toBe(3);
      expect(await redis.hset('h', { label: 'x' })).toBe(1);
      expect(await redis.hgetall('h')).toEqual({ ok: 3, label: 'x' });
      expect(await redis.hgetall('none')).toBeNull();
    });

    it('adds and removes set members once each', async () => {
      expect(await redis.sadd('s', 'a', 'b', 'a')).toBe(2);
      expect(await redis.srem('s', 'a', 'z')).toBe(1);
      expect(await redis.smembers('s')).toEqual(['b']);
      expect(await redis.srem('none', 'a')).toBe(0);
      expect(await redis.smembers('none')).toEqual([]);
    });

    it('drops the set key when its last member is removed', async () => {
      await redis.sadd('s', 'a', 'b');
      expect(await redis.srem('s', 'a')).toBe(1);
      expect(await redis.exists('s')).toBe(1);
      expect(await redis.srem('s', 'b', 'b')).toBe(1);
      expect(await redis.exists('s')).toBe(0);
    });

    it('answers a ping', async () => {
      expect(await redis.ping()).toBe('PONG');
    });

    it('reads many keys at once and a missing key as null', async () => {
      await redis.set('a', 'plain');
      await redis.set('b', { n: 1 });
      expect(await redis.mget('a', 'none', 'b')).toEqual(['plain', null, { n: 1 }]);
    });

    it('reads and deletes hash fields, and drops an emptied hash', async () => {
      await redis.hset('h', { a: 'x', b: 'y' });
      expect(await redis.hget('h', 'a')).toBe('x');
      expect(await redis.hget('h', 'none')).toBeNull();
      expect(await redis.hget('nohash', 'a')).toBeNull();
      expect(await redis.hdel('h', 'a', 'none')).toBe(1);
      expect(await redis.hdel('h', 'b')).toBe(1);
      expect(await redis.hdel('h', 'b')).toBe(0);
      expect(await redis.exists('h')).toBe(0);
    });

    it('scans every set member across pages and filters by pattern', async () => {
      await redis.sadd('idx', 'err:a', 'err:b', 'err:c', 'other:d');
      const seen: unknown[] = [];
      let cursor: number | string = 0;
      for (let page = 0; page < 20; page += 1) {
        const [next, batch]: [number | string, unknown[]] = await redis.sscan('idx', cursor, {
          count: 2,
        });
        seen.push(...batch);
        cursor = next;
        if (String(cursor) === '0') break;
      }
      expect(String(cursor)).toBe('0');
      expect([...seen].sort()).toEqual(['err:a', 'err:b', 'err:c', 'other:d']);
      const [, matched] = await redis.sscan('idx', 0, { match: 'err:*', count: 100 });
      expect([...matched].sort()).toEqual(['err:a', 'err:b', 'err:c']);
    });

    it('orders a sorted set by score then member and counts additions', async () => {
      expect(
        await redis.zadd(
          'z',
          { score: 2, member: 'b' },
          { score: 1, member: 'c' },
          { score: 2, member: 'a' },
        ),
      ).toBe(3);
      expect(await redis.zadd('z', { score: 5, member: 'c' })).toBe(0);
      expect(await redis.zrange('z', 0, -1)).toEqual(['a', 'b', 'c']);
      expect(await redis.zrange('z', 1, 1)).toEqual(['b']);
      expect(await redis.zrange('z', -2, -1)).toEqual(['b', 'c']);
      expect(await redis.zscore('z', 'c')).toBe(5);
      expect(await redis.zscore('z', 'none')).toBeNull();
      expect(await redis.zrange('none', 0, -1)).toEqual([]);
    });

    it('removes sorted set members and drops an emptied set', async () => {
      await redis.zadd('z', { score: 1, member: 'a' }, { score: 2, member: 'b' });
      expect(await redis.zrem('z', 'a', 'none')).toBe(1);
      expect(await redis.zrem('z', 'b')).toBe(1);
      expect(await redis.zrem('z', 'b')).toBe(0);
      expect(await redis.exists('z')).toBe(0);
    });

    it('removes the sorted set members whose score is in a range', async () => {
      await redis.zadd('z', { score: 1, member: 'a' }, { score: 2, member: 'b' });
      expect(await redis.zremrangebyscore('z', 0, 1)).toBe(1);
      expect(await redis.zrange('z', 0, -1)).toEqual(['b']);
      expect(await redis.zremrangebyscore('none', 0, 1)).toBe(0);
    });

    it('pushes to the head of a list, reads ranges and trims', async () => {
      expect(await redis.lpush('l', 'a', 'b')).toBe(2);
      expect(await redis.lpush('l', { n: 3 })).toBe(3);
      expect(await redis.lrange('l', 0, -1)).toEqual([{ n: 3 }, 'b', 'a']);
      expect(await redis.lrange('l', 1, 1)).toEqual(['b']);
      expect(await redis.ltrim('l', 0, 1)).toBe('OK');
      expect(await redis.lrange('l', 0, -1)).toEqual([{ n: 3 }, 'b']);
      expect(await redis.lrange('none', 0, -1)).toEqual([]);
    });

    it('runs a multi in order across hash, sorted set and list commands', async () => {
      await redis.zadd('z', { score: 1, member: 'a' });
      await redis.hset('h', { a: 'x' });
      await redis.lpush('l', 'old');
      const tx = redis.multi();
      tx.zrem('z', 'a');
      tx.hdel('h', 'a');
      tx.lpush('l', 'new');
      tx.ltrim('l', 0, 0);
      expect(await tx.exec()).toEqual([1, 1, 2, 'OK']);
      expect(await redis.lrange('l', 0, -1)).toEqual(['new']);
    });

    it('answers a fixed window limit as the algorithm defines', async () => {
      const limiter = new Ratelimit({
        redis: redis as never,
        limiter: Ratelimit.fixedWindow(3, '1 d'),
        prefix: 'contract:fixed',
      });
      const results = [];
      for (let call = 0; call < 5; call += 1) results.push(await limiter.limit('client'));
      expect(results.map(({ success }) => success)).toEqual([true, true, true, false, false]);
      expect(results.map(({ remaining }) => remaining)).toEqual([2, 1, 0, 0, 0]);
    });

    it('answers a sliding window limit as the algorithm defines', async () => {
      const limiter = new Ratelimit({
        redis: redis as never,
        limiter: Ratelimit.slidingWindow(3, '1 d'),
        prefix: 'contract:sliding',
      });
      const results = [];
      for (let call = 0; call < 5; call += 1) results.push(await limiter.limit('client'));
      expect(results.map(({ success }) => success)).toEqual([true, true, true, false, false]);
      expect(results.map(({ remaining }) => remaining)).toEqual([2, 1, 0, 0, 0]);
    });

    it('runs a pipeline in order and returns each result', async () => {
      const pipe = redis.pipeline();
      pipe.incr('p');
      pipe.expire('p', MINUTE_S, 'NX');
      pipe.set('q', 'v');
      expect(await pipe.exec()).toEqual([1, 1, 'OK']);
      expect(await redis.get('p')).toBe(1);
    });
  });
}
