import { Redis } from '@upstash/redis';
import { afterEach, inject, vi } from 'vitest';
import { redisCommand, upstashRestBridge } from '@/tests/redis/redis-bridge';
import { describeRedisContract, type RedisCommands } from '@/tests/support/redis-contract';

const url = inject('redisTestUrl');
const CONTRACT_UPSTASH_URL = 'https://contract-redis.upstash.invalid';
const CONTRACT_TOKEN = 'synthetic-token';

afterEach(() => {
  vi.unstubAllGlobals();
});

describeRedisContract('the Upstash client on a real Redis 7', async () => {
  vi.stubGlobal('fetch', vi.fn(upstashRestBridge(url).fetch));
  const client: RedisCommands = new Redis({
    url: CONTRACT_UPSTASH_URL,
    token: CONTRACT_TOKEN,
    enableTelemetry: false,
  });
  return {
    client,
    flush: async () => {
      await redisCommand(url, 'FLUSHDB');
    },
  };
});
