import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CHUNK_RECOVERY_DELAY_MS,
  CHUNK_RECOVERY_STORAGE_KEY,
  recoverFromChunkLoadError,
} from '@/lib/errors/chunk-load-recovery.client';

const reload = vi.fn();
const navigator = { onLine: true };
const stamps = new Map<string, string>();

beforeEach(() => {
  navigator.onLine = true;
  stamps.clear();
  vi.useFakeTimers();
  vi.stubGlobal('window', {
    navigator,
    location: { reload },
    sessionStorage: {
      getItem: (key: string) => stamps.get(key) ?? null,
      setItem: (key: string, value: string) => stamps.set(key, value),
    },
  });
});

afterEach(() => {
  reload.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('gives a navigation that aborted the chunk time to replace the page', () => {
  recoverFromChunkLoadError(new Error('Loading chunk 187 failed.'));

  vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS - 1);
  expect(reload).not.toHaveBeenCalled();
  expect(stamps.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(false);

  vi.advanceTimersByTime(1);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(stamps.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(true);
});

it('reloads once for several chunks that fail together', () => {
  recoverFromChunkLoadError(new Error('Loading chunk 187 failed.'));
  recoverFromChunkLoadError(new Error('Loading chunk 188 failed.'));

  vi.runAllTimers();

  expect(reload).toHaveBeenCalledTimes(1);
});

it('keeps the page when the connection drops before the reload', () => {
  recoverFromChunkLoadError(new Error('Loading chunk 187 failed.'));
  navigator.onLine = false;

  vi.runAllTimers();

  expect(reload).not.toHaveBeenCalled();
  expect(stamps.has(CHUNK_RECOVERY_STORAGE_KEY)).toBe(false);
});
