import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recoverFromChunkLoadError } from '@/lib/errors/chunk-load-recovery.client';

const navigation = vi.hoisted(() => {
  const target = new EventTarget();
  Object.defineProperty(window, 'navigation', { value: target, configurable: true });
  return target;
});

const HTTP_NOT_FOUND = 404;
const OTHER_PAGE = { sameDocument: false };

function navigate(destination: object, downloadRequest: string | null = null): void {
  navigation.dispatchEvent(Object.assign(new Event('navigate'), { destination, downloadRequest }));
}

async function loseChunk(): Promise<void> {
  recoverFromChunkLoadError(new Error('Failed to load chunk /_next/static/chunks/a.js'));
  await vi.advanceTimersByTimeAsync(0);
}

describe('chunk recovery while the visitor navigates', () => {
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    window.dispatchEvent(new Event('pageshow'));
    vi.stubGlobal('location', { ...window.location, reload });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: HTTP_NOT_FOUND })),
    );
  });
  afterEach(() => {
    reload.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the guard and the document once a navigation to another page started', async () => {
    navigate(OTHER_PAGE);

    await loseChunk();

    expect(reload).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
  });

  it('still recovers after a hash or history change in this document', async () => {
    navigate({ sameDocument: true });

    await loseChunk();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('recovers again when the page is restored from the back and forward cache', async () => {
    navigate(OTHER_PAGE);
    window.dispatchEvent(new Event('pageshow'));

    await loseChunk();

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
