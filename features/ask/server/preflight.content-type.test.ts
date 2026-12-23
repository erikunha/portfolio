import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn(),
}));
vi.mock('@upstash/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@upstash/redis')>()),
  Redis: { fromEnv: () => redis },
}));

function request(headers: Record<string, string>): Request {
  return new Request('http://localhost:3000/api/ask', {
    method: 'POST',
    headers: { 'x-real-ip': '127.0.0.1', ...headers },
    body: new TextEncoder().encode(JSON.stringify({ question: 'What does Erik build?' })),
  });
}

async function preflight(headers: Record<string, string>) {
  const { preflightAsk } = await import('@/features/ask/server/preflight');
  return preflightAsk(request(headers));
}

describe('ask preflight request headers', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', undefined);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    await redis.flushall();
  });

  it.each<[string, Record<string, string>]>([
    ['text/plain', { 'Content-Type': 'text/plain' }],
    ['no content type', {}],
  ])('answers 415 to a body sent with %s', async (_label, headers) => {
    const result = await preflight(headers);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(415);
  });

  it('accepts application/json with a charset', async () => {
    const result = await preflight({ 'Content-Type': 'application/json; charset=utf-8' });

    expect(result.ok).toBe(true);
  });

  it('refuses a foreign Origin sent without Sec-Fetch-Site', async () => {
    const result = await preflight({
      'Content-Type': 'application/json',
      origin: 'https://evil.example',
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(403);
  });
});
