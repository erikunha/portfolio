import { afterEach, expect, it, vi } from 'vitest';
import {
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

  const firstOfflineAttempt = recoverFromChunkLoadError(new Error('Loading chunk 187 failed.'));
  const secondOfflineAttempt = recoverFromChunkLoadError(new Error('Loading chunk 44391 failed.'));

  expect(reload).not.toHaveBeenCalled();
  expect(storage.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(false);
  expect([firstOfflineAttempt, secondOfflineAttempt]).toEqual([false, false]);

  navigator.onLine = true;
  browser.dispatchEvent(new Event('online'));

  expect(reload).not.toHaveBeenCalled();
  expect(storage.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(false);

  expect(recoverFromChunkLoadError(new Error('Loading chunk 508 failed.'))).toBe(true);
  expect(storage.get(CHUNK_RECOVERY_STORAGE_KEY)).toBe(String(now));
  expect(recoverFromChunkLoadError(new Error('Loading chunk 617 failed.'))).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});
