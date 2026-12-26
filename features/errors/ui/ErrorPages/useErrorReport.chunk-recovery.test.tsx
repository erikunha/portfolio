import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { CHUNK_RECOVERY_STORAGE_KEY } from '@/lib/errors/chunk-load-recovery.client';
import { useErrorReport } from './ErrorPages.client';
import { GlobalErrorPage } from './GlobalErrorPage.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const CHUNK_MESSAGE =
  'Failed to load chunk /_next/static/immutable/chunks/3pjezcwcinob5.js from module 44391';
const HTTP_NO_CONTENT = 204;
const HTTP_NOT_FOUND = 404;
const ROUTE_PREFIX = '[RouteError]';

function chunkError(): Error {
  const error = new Error(CHUNK_MESSAGE);
  error.name = 'ChunkLoadError';
  return error;
}

function Reporter({ error }: { error: Error }) {
  useErrorReport(ROUTE_PREFIX, error);
  return null;
}

describe('route and global error pages recover from a chunk load error', () => {
  const reload = vi.fn();
  const fetchSpy = vi.fn(
    async (_input: unknown, init?: RequestInit) =>
      new Response(null, {
        status: init?.method === 'HEAD' ? HTTP_NOT_FOUND : HTTP_NO_CONTENT,
      }),
  );

  function reportsSent(): number {
    return fetchSpy.mock.calls.filter(([, init]) => init?.method === 'POST').length;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    window.sessionStorage.clear();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('location', { ...window.location, reload });
  });
  afterEach(() => {
    vi.useRealTimers();
    reload.mockReset();
    fetchSpy.mockClear();
    vi.unstubAllGlobals();
  });

  it('reports the chunk error and then reloads once', async () => {
    render(<Reporter error={chunkError()} />);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSpy).toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    const [firstPost] = fetchSpy.mock.invocationCallOrder;
    const [firstReload] = reload.mock.invocationCallOrder;
    expect(firstPost).toBeLessThan(firstReload ?? Number.NEGATIVE_INFINITY);
  });

  it('does not reload when the guard is already spent', async () => {
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));
    render(<Reporter error={chunkError()} />);
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload for an error that is not a chunk load failure', async () => {
    render(<Reporter error={new Error('boom')} />);
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports and reloads once from the global error screen', async () => {
    render(<GlobalErrorPage error={chunkError()} retry={vi.fn()} />, { container: document });
    await act(() => vi.dynamicImportSettled());
    await vi.advanceTimersByTimeAsync(0);
    expect(reportsSent()).toBe(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
