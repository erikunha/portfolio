import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const connectionMock = vi.fn(() => Promise.resolve());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: connectionMock,
}));

const REDIS_ENV = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
];

describe('GET /api/healthz with no Redis configured (Preview and Development)', () => {
  let logs: LogSpy;

  beforeEach(() => {
    logs = spyOnLog();
    for (const name of REDIS_ENV) vi.stubEnv(name, '');
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('answers 503 degraded and logs no error, so a preview without a store is not a failure', async () => {
    const { GET } = await import('@/app/api/healthz/route');
    const res = await GET(new Request('http://localhost/api/healthz') as unknown as NextRequest);
    expect(res.status).toBe(503);
    expect((await res.json()).status).toBe('degraded');
    expect(logs.error).not.toHaveBeenCalled();
  });
});
