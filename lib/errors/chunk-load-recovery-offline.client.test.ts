import { afterEach, expect, it, vi } from 'vitest';
import {
  CHUNK_RECOVERY_DELAY_MS,
  CHUNK_RECOVERY_STORAGE_KEY,
  recoverFromChunkLoadError,
} from '@/lib/errors/chunk-load-recovery.client';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps the loaded document and preserves recovery for a later online chunk failure', () => {
  const now = Date.UTC(2026, 11, 14, 12);
  const reload = vi.fn();
  const storage = new Map<string, string>();
  const navigator = { onLine: false };
  const browser = Object.assign(new EventTarget(), {
    navigator,
    location: { reload },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });

  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('window', browser);

  recoverFromChunkLoadError(new Error('Loading chunk 187 failed.'));
  recoverFromChunkLoadError(new Error('Loading chunk 44391 failed.'));
  vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);

  expect(reload).not.toHaveBeenCalled();
  expect(storage.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(false);

  navigator.onLine = true;
  browser.dispatchEvent(new Event('online'));
  vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);

  expect(reload).not.toHaveBeenCalled();
  expect(storage.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(false);

  vi.setSystemTime(now);
  recoverFromChunkLoadError(new Error('Loading chunk 508 failed.'));
  recoverFromChunkLoadError(new Error('Loading chunk 617 failed.'));
  vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);
  expect(storage.get(CHUNK_RECOVERY_STORAGE_KEY)).toBe(String(now + CHUNK_RECOVERY_DELAY_MS));
  expect(reload).toHaveBeenCalledTimes(1);
});
