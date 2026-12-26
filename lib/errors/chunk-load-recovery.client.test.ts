import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RECOVERY_STORAGE_KEY,
  CHUNK_RECOVERY_WINDOW_MS,
  recoverFromChunkLoadError,
} from '@/lib/errors/chunk-load-recovery.client';

const ORIGIN = 'https://site.example';
const CHUNK_PATH = '/_next/static/immutable/chunks/3pjezcwcinob5.js';
const STYLE_PATH = '/_next/static/chunks/0-9nhihq6-2un.css';
const TURBOPACK_MESSAGE = `Failed to load chunk ${CHUNK_PATH} from module 44391`;
const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);

function chunkError(message = TURBOPACK_MESSAGE): Error {
  const error = new Error(message);
  error.name = 'ChunkLoadError';
  return error;
}

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

async function fail(...errors: unknown[]): Promise<void> {
  for (const error of errors) recoverFromChunkLoadError(error);
  await vi.advanceTimersByTimeAsync(0);
}

describe('recoverFromChunkLoadError', () => {
  const reload = vi.fn();
  const server = vi.fn<(url: string, init: RequestInit) => Promise<{ status: number }>>();
  let storage = memoryStorage();

  function answer(status: number): void {
    server.mockResolvedValue({ status });
  }

  function asked(): string[] {
    return server.mock.calls.map(([url]) => url);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    storage = memoryStorage();
    answer(404);
    vi.stubGlobal('window', {
      sessionStorage: storage,
      location: { origin: ORIGIN, reload },
      document: { querySelectorAll: () => [] },
    });
    vi.stubGlobal('fetch', server);
  });
  afterEach(() => {
    reload.mockReset();
    server.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks the server for the headers of the chunk, past every browser cache', async () => {
    await fail(chunkError());

    expect(asked()).toEqual([CHUNK_PATH]);
    expect(server.mock.calls[0]?.[1]).toMatchObject({ method: 'HEAD', cache: 'no-store' });
  });

  it('gives up on an answer after five seconds, so a late one cannot reload', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await fail(chunkError());

    expect(timeout).toHaveBeenCalledWith(5_000);
    expect(server.mock.calls[0]?.[1].signal).toBe(timeout.mock.results[0]?.value);
  });

  it.each([
    ['a style chunk', `Failed to load chunk ${STYLE_PATH} from module 7`, STYLE_PATH],
    [
      'a chunk pinned to a deployment',
      `Failed to load chunk ${CHUNK_PATH}?dpl=abc from module 7`,
      `${CHUNK_PATH}?dpl=abc`,
    ],
    [
      'a runtime dependency',
      `Failed to load chunk ${CHUNK_PATH} as a runtime dependency of chunk static/chunks/a.js`,
      CHUNK_PATH,
    ],
  ])('takes the address of %s from the message', async (_label, message, path) => {
    await fail(chunkError(message));

    expect(asked()).toEqual([path]);
  });

  it.each([
    ['an error without the ChunkLoadError name', new Error(TURBOPACK_MESSAGE)],
    ['a window error message string', `Uncaught ChunkLoadError: ${TURBOPACK_MESSAGE}`],
  ])('takes the address from %s', async (_label, error) => {
    await fail(error);

    expect(asked()).toEqual([CHUNK_PATH]);
  });

  it('takes a revoked proxy without throwing', async () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();

    await fail(proxy);

    expect(server).not.toHaveBeenCalled();
  });

  it.each([404, 410])('reloads once and stamps the guard on a %i answer', async (status) => {
    answer(status);

    await fail(chunkError());

    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.store.get(CHUNK_RECOVERY_STORAGE_KEY)).toBe(String(NOW));
  });

  it('reloads once for several chunks that are gone together', async () => {
    await fail(chunkError(), chunkError(`Failed to load chunk ${STYLE_PATH} from module 7`));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload a second time inside the window', async () => {
    await fail(chunkError());
    vi.setSystemTime(NOW + CHUNK_RECOVERY_WINDOW_MS - 1);
    await fail(chunkError());

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again once the window has passed', async () => {
    await fail(chunkError());
    vi.setSystemTime(NOW + CHUNK_RECOVERY_WINDOW_MS);
    await fail(chunkError());

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('treats a stamp from the future as spent', async () => {
    storage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(NOW + CHUNK_RECOVERY_WINDOW_MS * 10));

    await fail(chunkError());

    expect(reload).not.toHaveBeenCalled();
  });

  it('ignores a stamp that is not a number', async () => {
    storage.setItem(CHUNK_RECOVERY_STORAGE_KEY, 'garbage');

    await fail(chunkError());

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([200, 403, 500, 503])(
    'keeps the document and the guard on a %i answer',
    async (status) => {
      answer(status);

      await fail(chunkError());

      expect(server).toHaveBeenCalledTimes(1);
      expect(reload).not.toHaveBeenCalled();
      expect(storage.store.size).toBe(0);
    },
  );

  it('keeps the document and the guard when the server cannot be asked, as when offline', async () => {
    server.mockRejectedValue(new TypeError('Failed to fetch'));

    await fail(chunkError());

    expect(server).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(storage.store.size).toBe(0);
  });

  it('asks again when the same failure arrives after the connection returns', async () => {
    const error = chunkError();
    server.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await fail(error);
    await fail(error);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a chunk error without an address', chunkError('Loading chunk 187 failed.')],
    ['another origin', chunkError('Failed to load chunk https://other.example/_next/static/a.js')],
    ['a protocol relative address', chunkError('Failed to load chunk //other.example/a.js')],
    ['a path outside the build assets', chunkError('Failed to load chunk /api/log from module 7')],
    ['a path that climbs out', chunkError('Failed to load chunk /_next/static/../../api/log')],
    ['an encoded climb', chunkError('Failed to load chunk /_next/static/%2e%2e/%2E%2E/api/log')],
    ['a path under another folder', chunkError('Failed to load chunk /docs/_next/static/a.js')],
    [
      'an unrelated error that names a chunk',
      new TypeError(`x is not a function at ${CHUNK_PATH}`),
    ],
    ['a text that only quotes the message', new Error(`got "${TURBOPACK_MESSAGE}" from a user`)],
    ['a plain object', { message: TURBOPACK_MESSAGE }],
    ['null', null],
    ['undefined', undefined],
  ])('asks nothing and keeps the document for %s', async (_label, error) => {
    await fail(error);

    expect(server).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    [
      'written',
      {
        getItem: () => null,
        setItem: () => {
          throw new DOMException('denied', 'SecurityError');
        },
      },
    ],
    [
      'read',
      {
        getItem: () => {
          throw new DOMException('denied', 'SecurityError');
        },
        setItem: vi.fn(),
      },
    ],
  ])('does not reload when the guard cannot be %s', async (_label, sessionStorage) => {
    vi.stubGlobal('window', { sessionStorage, location: { origin: ORIGIN, reload } });

    await fail(chunkError());

    expect(reload).not.toHaveBeenCalled();
  });
});
