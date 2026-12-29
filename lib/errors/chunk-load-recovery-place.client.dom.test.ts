import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recoverFromChunkLoadError, returnToPlace } from '@/lib/errors/chunk-load-recovery.client';

const HTTP_NOT_FOUND = 404;
const READER_PX = 6400;

async function loseChunk(): Promise<void> {
  recoverFromChunkLoadError(new Error('Failed to load chunk /_next/static/chunks/a.js'));
  await vi.advanceTimersByTimeAsync(0);
}

describe('chunk recovery keeps the reader where they were', () => {
  const reload = vi.fn();
  const scrollTo = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    window.dispatchEvent(new Event('pageshow'));
    vi.stubGlobal('location', { ...window.location, pathname: '/', reload });
    vi.stubGlobal('scrollY', READER_PX);
    vi.stubGlobal('scrollTo', scrollTo);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: HTTP_NOT_FOUND })),
    );
  });
  afterEach(() => {
    reload.mockReset();
    scrollTo.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns to the same place once after the reload', async () => {
    await loseChunk();
    expect(reload).toHaveBeenCalledOnce();

    returnToPlace();
    returnToPlace();

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: READER_PX, behavior: 'instant' });
  });

  it('leaves another page where it opens', async () => {
    await loseChunk();
    vi.stubGlobal('location', { ...window.location, pathname: '/cv', reload });

    returnToPlace();

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('waits for the page to be parsed before it scrolls', async () => {
    await loseChunk();
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');

    returnToPlace();
    expect(scrollTo).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('DOMContentLoaded'));

    expect(scrollTo).toHaveBeenCalledOnce();
    readyState.mockRestore();
  });
});
