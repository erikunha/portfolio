import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RECOVERY_DELAY_MS,
  CHUNK_RECOVERY_STORAGE_KEY,
} from '@/lib/errors/chunk-load-recovery.client';
import { useErrorReport } from './ErrorPages.client';
import { GlobalErrorPage } from './GlobalErrorPage.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const CHUNK_MESSAGE =
  'Failed to load chunk /_next/static/immutable/chunks/3pjezcwcinob5.js from module 44391';
const HTTP_NO_CONTENT = 204;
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
  const fetchSpy = vi.fn(async () => new Response(null, { status: HTTP_NO_CONTENT }));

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

  it('reports the chunk error and then reloads once', () => {
    render(<Reporter error={chunkError()} />);
    vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);
    expect(fetchSpy).toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    const [firstPost] = fetchSpy.mock.invocationCallOrder;
    const [firstReload] = reload.mock.invocationCallOrder;
    expect(firstPost).toBeLessThan(firstReload ?? Number.NEGATIVE_INFINITY);
  });

  it('does not reload when the guard is already spent', () => {
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));
    render(<Reporter error={chunkError()} />);
    vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload for an error that is not a chunk load failure', () => {
    render(<Reporter error={new Error('boom')} />);
    vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports and reloads once from the global error screen', async () => {
    render(<GlobalErrorPage error={chunkError()} retry={vi.fn()} />, { container: document });
    await act(() => vi.dynamicImportSettled());
    vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
