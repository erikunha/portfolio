import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFetch, jsonResponse } from '@/tests/support/fetch';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the shared fetch fake', () => {
  it('answers through the responder and records each request with its body', async () => {
    const stub = installFetch((request) =>
      jsonResponse({ path: new URL(request.url).pathname }, { status: 202 }),
    );

    const response = await fetch('/api/log', { method: 'POST', body: '{"a":1}' });

    expect(response.status).toBe(202);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({ path: '/api/log' });
    const [request] = stub.requests();
    expect(request?.method).toBe('POST');
    expect(await request?.text()).toBe('{"a":1}');
  });

  it('switches to a new responder for later calls', async () => {
    const stub = installFetch();
    stub.respondWith(() => new Response('down', { status: 503 }));

    const response = await fetch('https://example.invalid/x');

    expect(response.status).toBe(503);
    expect(stub.requests().map((request) => request.url)).toEqual(['https://example.invalid/x']);
  });

  it('rejects the way a network failure does when the responder throws', async () => {
    installFetch(() => {
      throw new TypeError('fetch failed');
    });
    await expect(fetch('https://example.invalid/x')).rejects.toThrow('fetch failed');
  });
});
