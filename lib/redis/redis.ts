import { Redis, type Requester } from '@upstash/redis';
import { REDIS_ENV_PAIRS } from '@/lib/redis/redis-env';

const REDIS_RETRIES = 1;
const REDIS_RETRY_BACKOFF_MS = 50;
const REDIS_REQUEST_TIMEOUT_MS = 3_000;

let _redis: Redis | undefined;

export { REDIS_ENV_PAIRS };

const REDIS_ENV_NAMES = REDIS_ENV_PAIRS.map(({ url, token }) => `${url} and ${token}`).join(' or ');

export class RedisNotConfiguredError extends Error {
  constructor() {
    super(`Redis is not configured: ${REDIS_ENV_NAMES} must be set`);
    this.name = 'RedisNotConfiguredError';
  }
}

export function isRedisNotConfigured(err: unknown): boolean {
  return err instanceof RedisNotConfiguredError;
}

const notConfiguredRequester: Requester = {
  request: () => Promise.reject(new RedisNotConfiguredError()),
};

function rejectedClient(): Redis {
  return new Redis(notConfiguredRequester);
}

export function hasRedisCredentials(): boolean {
  // biome-ignore lint/style/noProcessEnv: REDIS_ENV_PAIRS names the variables, so the read is by dynamic name, and Redis.fromEnv reads the same live process env
  return REDIS_ENV_PAIRS.some(({ url, token }) => Boolean(process.env[url] && process.env[token]));
}

export function getRedis(): Redis {
  if (_redis) return _redis;
  if (!hasRedisCredentials()) return rejectedClient();
  const instance = Redis.fromEnv({
    retry: { retries: REDIS_RETRIES, backoff: () => REDIS_RETRY_BACKOFF_MS },
    signal: () => AbortSignal.timeout(REDIS_REQUEST_TIMEOUT_MS),
  });
  _redis = instance;
  return instance;
}
