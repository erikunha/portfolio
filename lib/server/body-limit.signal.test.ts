import { describe, expect, it } from 'vitest';
import { withBodyLimit } from './body-limit';

const LIMIT = 64;
const TARGET = 'https://example.test/api/mcp';

async function signalSeenBy(request: Request): Promise<AbortSignal | undefined> {
  let seen: AbortSignal | undefined;
  await withBodyLimit(async (req) => {
    seen = req.signal;
    return new Response(null, { status: 204 });
  }, LIMIT)(request);
  return seen;
}

describe('withBodyLimit and a visitor who leaves', () => {
  it.each([
    ['with a body', { method: 'POST', body: '{}' }],
    ['without a body', { method: 'GET' }],
  ])('tells the handler of a request %s that the visitor left', async (_label, init) => {
    const visitor = new AbortController();
    const seen = await signalSeenBy(new Request(TARGET, { ...init, signal: visitor.signal }));
    expect(seen?.aborted).toBe(false);
    visitor.abort();
    expect(seen?.aborted).toBe(true);
  });

  it('still answers a request whose signal belongs to another runtime realm', async () => {
    const real = new Request(TARGET);
    const foreign = {
      url: real.url,
      method: real.method,
      headers: real.headers,
      body: null,
      signal: { aborted: false },
    } as unknown as Request;
    expect((await signalSeenBy(foreign))?.aborted).toBe(false);
  });
});
