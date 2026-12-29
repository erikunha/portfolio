import {
  dropRedisCredentials,
  EVAL_PUBLISH_ENV,
  isPublishEnabled,
  type RedisCredentials,
  restoreRedisCredentials,
} from '@/evals/ask/publish-gate';
import { getRedis, hasRedisCredentials } from '@/lib/redis/redis';
import { REDIS_ENV_PAIRS } from '@/lib/redis/redis-env';

const REDACTED = '[redacted]';
const MIN_REDACTED_LENGTH = 8;
const ECHOED_COMMAND = /,?\s*command was[\s\S]*$/;

// biome-ignore lint/style/noProcessEnv: the live process env is the subject here: this module restores and drops Redis credentials on it by design, and the validated env module is a snapshot taken at import
const liveEnv = (): NodeJS.ProcessEnv => process.env;

function hostsOf(value: string): string[] {
  try {
    const parsed = new URL(value);
    return [parsed.host, parsed.hostname];
  } catch {
    return [];
  }
}

function credentialValues(env: NodeJS.ProcessEnv): string[] {
  const values = new Set<string>();
  for (const { url, token } of REDIS_ENV_PAIRS) {
    for (const name of [url, token]) {
      const raw = env[name];
      if (!raw) continue;
      values.add(raw);
      values.add(raw.trim());
    }
    for (const host of hostsOf((env[url] ?? '').trim())) values.add(host);
  }
  return [...values]
    .filter((value) => value.length >= MIN_REDACTED_LENGTH)
    .sort((a, b) => b.length - a.length);
}

function redactSecrets(message: string): string {
  let redacted = message.replace(ECHOED_COMMAND, '');
  for (const value of credentialValues(liveEnv())) {
    redacted = redacted.split(value).join(REDACTED);
  }
  return redacted;
}

export type PublishResult = { published: boolean; skipped?: string; error?: string };

export async function publishAggregate(key: string, aggregate: unknown): Promise<PublishResult> {
  if (!isPublishEnabled(liveEnv())) {
    return { published: false, skipped: `${EVAL_PUBLISH_ENV} is not set` };
  }
  if (!hasRedisCredentials()) {
    return { published: false, error: 'no Redis credentials are set, nothing was written' };
  }
  try {
    await getRedis().set(key, JSON.stringify(aggregate));
    return { published: true };
  } catch (err) {
    return {
      published: false,
      error: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }
}

export async function publishWithCredentials(
  key: string,
  aggregate: unknown,
  credentials: RedisCredentials,
): Promise<PublishResult> {
  restoreRedisCredentials(liveEnv(), credentials);
  try {
    return await publishAggregate(key, aggregate);
  } finally {
    dropRedisCredentials(liveEnv(), credentials);
  }
}

export async function readAggregate(key: string): Promise<{ value: unknown } | { error: string }> {
  if (!hasRedisCredentials()) return { error: 'no Redis credentials are set' };
  try {
    return { value: await getRedis().get(key) };
  } catch (err) {
    return { error: redactSecrets(err instanceof Error ? err.message : String(err)) };
  }
}
