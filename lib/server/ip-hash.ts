import 'server-only';

import { env } from '@/lib/env';
import { withTimeout } from '@/lib/http/with-timeout';
import { log } from '@/lib/log/log';
import { getRedis } from '@/lib/redis/redis';

const IP_HASH_HEX_CHARS = 16;

const SALT_KEY = 'meta:deploy-salt';
const SALT_BYTES = 32;
const SHARED_SALT_WAIT_MS = 500;
const SHARED_SALT_RETRY_PAUSE_MS = 30_000;

let sharedSalt: string | null = null;
let instanceSalt: string | null = null;
let pendingRead: Promise<void> | null = null;
let nextReadAt = 0;

function randomSalt(): string {
  const bytes = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString('base64');
}

async function readSharedSalt(): Promise<string> {
  const envSalt = env.DEPLOY_SALT;
  if (envSalt) return envSalt;

  // biome-ignore lint/style/noProcessEnv: NODE_ENV is the Next runtime mode, inlined at build so the literal form lets the dev salt branch drop out of production; it is not configuration the env schema owns
  if (process.env.NODE_ENV !== 'production') {
    return 'portfolio';
  }

  const redis = getRedis();

  const existing = await redis.get<string>(SALT_KEY);
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }

  const generated = randomSalt();

  const setResult = await redis.set(SALT_KEY, generated, { nx: true });
  if (setResult === 'OK') return generated;

  const winner = await redis.get<string>(SALT_KEY);
  if (typeof winner === 'string' && winner.length > 0) return winner;

  throw new Error(
    'DEPLOY_SALT auto-resolution failed: Upstash did not persist the salt. ' +
      'Set the DEPLOY_SALT environment variable manually as an escape hatch.',
  );
}

function refreshSharedSalt(): Promise<void> {
  pendingRead ??= readSharedSalt()
    .then((salt) => {
      sharedSalt = salt;
    })
    .catch((err: unknown) => {
      nextReadAt = Date.now() + SHARED_SALT_RETRY_PAUSE_MS;
      log.warn('shared ip salt read failed', { err });
    })
    .finally(() => {
      pendingRead = null;
    });
  return pendingRead;
}

function fallbackSalt(): string {
  if (instanceSalt === null) {
    instanceSalt = randomSalt();
    log.warn('hashing ip addresses with an instance salt', {});
  }
  return instanceSalt;
}

async function currentSalt(): Promise<string> {
  if (sharedSalt === null && Date.now() >= nextReadAt) {
    const read = refreshSharedSalt();
    if (instanceSalt === null) {
      await withTimeout(() => read, SHARED_SALT_WAIT_MS).catch(() => undefined);
    }
  }
  return sharedSalt ?? fallbackSalt();
}

export async function hashIp(ip: string): Promise<string> {
  const salt = await currentSalt();
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip + salt));
  return Buffer.from(bytes).toString('hex').slice(0, IP_HASH_HEX_CHARS);
}
