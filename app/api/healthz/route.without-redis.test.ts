import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const connectionMock = vi.fn(() => Promise.resolve());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: connectionMock,
}));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

const REDIS_ENV = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
];

describe('GET /api/healthz with no Redis configured (Preview and Development)', () => {
  beforeEach(() => {
    vi.resetModules();
    for (const name of REDIS_ENV) vi.stubEnv(name, '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('answers 503 degraded and logs no error, so a preview without a store is not a failure', async () => {
    const { GET } = await import('@/app/api/healthz/route');
    const { log } = await import('@/lib/log/log');
    const res = await GET(new Request('http://localhost/api/healthz') as unknown as NextRequest);
    expect(res.status).toBe(503);
    expect((await res.json()).status).toBe('degraded');
    expect(log.error).not.toHaveBeenCalled();
  });
});
