import { act, render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { LazyIsland } from '@/components/LazyIsland';
import { CHUNK_RECOVERY_STORAGE_KEY } from '@/lib/errors/chunk-load-recovery.client';
import { ErrorBoundary } from './ErrorBoundary.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const CHUNK_MESSAGE =
  'Failed to load chunk /_next/static/immutable/chunks/3pjezcwcinob5.js from module 44391';
const HTTP_NO_CONTENT = 204;
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;

function chunkError(): Error {
  const error = new Error(CHUNK_MESSAGE);
  error.name = 'ChunkLoadError';
  return error;
}

function CrashWith({ error }: { error: Error }): never {
  throw error;
}

function posted(fetchSpy: ReturnType<typeof vi.fn>): string[] {
  return fetchSpy.mock.calls.map(([, init]) => String((init as RequestInit).body));
}

describe('chunk load recovery', () => {
  const reload = vi.fn();
  let chunkStatus = HTTP_NOT_FOUND;
  const fetchSpy = vi.fn(
    async (_input: unknown, init?: RequestInit) =>
      new Response(null, { status: init?.method === 'HEAD' ? chunkStatus : HTTP_NO_CONTENT }),
  );

  beforeEach(() => {
    chunkStatus = HTTP_NOT_FOUND;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    window.sessionStorage.clear();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('location', { ...window.location, reload });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    reload.mockReset();
    fetchSpy.mockClear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reloads once when the boundary catches a chunk load error and still reports it', async () => {
    render(
      <ErrorBoundary>
        <CrashWith error={chunkError()} />
      </ErrorBoundary>,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(posted(fetchSpy).some((body) => body.includes(CHUNK_MESSAGE))).toBe(true);
  });

  it('swaps the fallback of an island once the page has to stay on a removed chunk', async () => {
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));
    render(
      <ErrorBoundary fallback={<p>try again</p>} stale={<p>load the page again</p>}>
        <CrashWith error={chunkError()} />
      </ErrorBoundary>,
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('load the page again')).toBeTruthy();
    expect(screen.queryByText('try again')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('shows a reload button and keeps the document while the server still has the chunk', async () => {
    chunkStatus = HTTP_OK;
    render(
      <ErrorBoundary>
        <CrashWith error={chunkError()} />
      </ErrorBoundary>,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '[ RELOAD ]' })).toBeTruthy();
  });

  it('shows the fallback and does not reload again once the guard is spent', async () => {
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));
    render(
      <ErrorBoundary>
        <CrashWith error={chunkError()} />
      </ErrorBoundary>,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(posted(fetchSpy).some((body) => body.includes(CHUNK_MESSAGE))).toBe(true);
  });

  it.each([
    [
      'throws on read',
      Object.defineProperty(new Error(), 'message', {
        get: () => {
          throw new Error('hostile');
        },
      }),
    ],
    ['is a symbol', Object.assign(new Error(), { message: Symbol('hostile') })],
  ])('keeps the fallback for an error whose message %s', async (_label, error) => {
    render(
      <ErrorBoundary>
        <CrashWith error={error} />
      </ErrorBoundary>,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload for an ordinary render error', async () => {
    render(
      <ErrorBoundary>
        <CrashWith error={new Error('island crash')} />
      </ErrorBoundary>,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads when a lazy island import rejects with a chunk load error', async () => {
    const Island = lazy(() => Promise.reject(chunkError()));
    await act(async () => {
      render(
        <LazyIsland loading={<p>loading</p>}>
          <Island />
        </LazyIsland>,
      );
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['carries the error object', chunkError()],
    ['carries only the message', null],
  ])('reloads when a window error %s', async (_label, error) => {
    await import('@/lib/errors/error-bridge.client');
    window.dispatchEvent(
      Object.assign(new Event('error'), {
        message: `Uncaught ChunkLoadError: ${CHUNK_MESSAGE}`,
        error,
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(posted(fetchSpy).some((body) => body.includes(CHUNK_MESSAGE))).toBe(true);
    });
  });

  it('reloads when a chunk load rejection is unhandled', async () => {
    await import('@/lib/errors/error-bridge.client');
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: chunkError() }));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload from the bridge when the guard is spent or the error is unrelated', async () => {
    await import('@/lib/errors/error-bridge.client');
    window.dispatchEvent(
      Object.assign(new Event('error'), { message: 'boom', error: new Error('boom') }),
    );
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: chunkError() }));
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
  });
});
