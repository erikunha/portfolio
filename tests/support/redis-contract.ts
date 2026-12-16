import { beforeEach, describe, expect, it } from 'vitest';

export type ExpireOption = 'NX' | 'XX' | 'GT' | 'LT';

export interface SetOptions {
  nx?: boolean;
  xx?: boolean;
  ex?: number;
  px?: number;
}

export interface RedisPipelineCommands {
  incr(key: string): unknown;
  expire(key: string, seconds: number, option?: ExpireOption): unknown;
  set(key: string, value: unknown, options?: SetOptions): unknown;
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
  pipeline(): RedisPipelineCommands;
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
