import { Redis } from '@upstash/redis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from '@/lib/log/log';

vi.hoisted(() => {
  vi.stubEnv('NEXT_RUNTIME', 'edge');
});

const SECRET = 'where does the visitor live';
const REASON = 'ERR max request size exceeded';

async function refusedByStore(): Promise<Error> {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ error: REASON }), { status: 400 })),
  );
  const store = new Redis({ url: 'https://redis.test', token: 'test-token', retry: false });
  return store.set('ask:log:key', JSON.stringify({ question: SECRET })).then(
    () => {
      throw new Error('the write did not fail');
    },
    (error: Error) => error,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the edge logger never prints the command of a failed store write', () => {
  it('for a whole error object, a string holding its message and the message itself', async () => {
    const failed = await refusedByStore();
    const printed = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(failed.message).toContain(SECRET);

    log.warn('KV write failed', { err: failed });
    log.error('KV write failed', { errors: failed.message });
    log.info(failed.message);

    const lines = printed.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toContain(REASON);
      expect(line).not.toContain(SECRET);
    }
  });
});
