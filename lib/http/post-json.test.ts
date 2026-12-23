import { afterEach, describe, expect, it, vi } from 'vitest';
import { postJson } from './post-json';

const URL_UNDER_TEST = 'https://example.test/api';
const TIMEOUT_MS = 500;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('postJson', () => {
  it('posts the body as JSON and keeps the headers of the caller', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { response, data } = await postJson(
      URL_UNDER_TEST,
      { a: 1 },
      { headers: { 'x-trace': 't' }, timeoutMs: TIMEOUT_MS },
    );
    expect(data).toEqual({ ok: true });
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      URL_UNDER_TEST,
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-trace': 't' },
        body: '{"a":1}',
      }),
    );
  });

  it('returns null data for a body that is not JSON and keeps the status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>', { status: 502 })),
    );
    const { response, data } = await postJson(URL_UNDER_TEST, {}, { timeoutMs: TIMEOUT_MS });
    expect(response.status).toBe(502);
    expect(data).toBeNull();
  });

  it('aborts a request that outlives its timeout', async () => {
    vi.useFakeTimers();
    const aborted = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) => {
            init.signal?.addEventListener('abort', () => {
              aborted();
              reject(init.signal?.reason);
            });
          }),
      ),
    );
    const pending = expect(
      postJson(URL_UNDER_TEST, {}, { timeoutMs: TIMEOUT_MS }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(aborted).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
  });

  it.each([
    ['answers', () => Promise.resolve(Response.json({}))],
    ['fails', () => Promise.reject(new TypeError('offline'))],
  ])('leaves no timer behind when the request %s', async (_label, respond) => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(respond));
    await postJson(URL_UNDER_TEST, {}, { timeoutMs: TIMEOUT_MS }).catch(() => undefined);
    expect(vi.getTimerCount()).toBe(0);
  });
});
