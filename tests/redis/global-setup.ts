import type { TestProject } from 'vitest/node';
import { REDIS_TEST_URL_ENV, redisCommand } from './redis-bridge';

const MINIMUM_REDIS_MAJOR = 7;
const VERSION_LINE = /^redis_version:(\d+)\./m;

declare module 'vitest' {
  export interface ProvidedContext {
    redisTestUrl: string;
  }
}

export const MISSING_REDIS_TEST_URL = `BLOCKED: ${REDIS_TEST_URL_ENV} is not set. The redis project runs the contact outbox Lua scripts against a real Redis ${MINIMUM_REDIS_MAJOR} and never passes without one. Start a disposable server (docker run -d --rm -p 6379:6379 redis:7-alpine) and run: ${REDIS_TEST_URL_ENV}=redis://127.0.0.1:6379 pnpm test:redis`;

export default async function setup(project: TestProject): Promise<void> {
  const url = process.env[REDIS_TEST_URL_ENV];
  if (!url) throw new Error(MISSING_REDIS_TEST_URL);
  const info = String(await redisCommand(url, 'INFO', 'server'));
  const major = Number(VERSION_LINE.exec(info)?.[1]);
  if (!(major >= MINIMUM_REDIS_MAJOR)) {
    throw new Error(
      `BLOCKED: the Redis at ${REDIS_TEST_URL_ENV} reports major version ${major}; the contact outbox scripts are proven on Redis ${MINIMUM_REDIS_MAJOR} or later`,
    );
  }
  project.provide('redisTestUrl', url);
}
