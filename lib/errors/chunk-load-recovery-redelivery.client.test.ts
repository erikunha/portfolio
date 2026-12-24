import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CHUNK_RECOVERY_DELAY_MS,
  CHUNK_RECOVERY_STORAGE_KEY,
  CHUNK_RECOVERY_WINDOW_MS,
  recoverFromChunkLoadError,
} from '@/lib/errors/chunk-load-recovery.client';

const CHUNK_MESSAGE = 'Loading chunk 187 failed.';
const OFFLINE_TIME = Date.UTC(2026, 11, 14, 12);
const RECONNECT_TIME = OFFLINE_TIME + 1000;
const ONLINE_FAILURE_TIME = RECONNECT_TIME + 1000;

const reload = vi.fn();
const navigator = { onLine: false };
const stamps = new Map<string, string>();
const setItem = vi.fn((key: string, value: string) => {
  stamps.set(key, value);
});

function failAndWait(error: unknown): void {
  recoverFromChunkLoadError(error);
  vi.advanceTimersByTime(CHUNK_RECOVERY_DELAY_MS);
}

beforeEach(() => {
  navigator.onLine = false;
  stamps.clear();
  vi.useFakeTimers();
  vi.setSystemTime(OFFLINE_TIME);
  vi.stubGlobal('window', {
    navigator,
    location: { reload },
    sessionStorage: { getItem: (key: string) => stamps.get(key) ?? null, setItem },
  });
});

afterEach(() => {
  reload.mockClear();
  setItem.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps a previously offline chunk error from reloading after reconnect', () => {
  const error = new Error(CHUNK_MESSAGE);
  failAndWait(error);

  navigator.onLine = true;
  vi.setSystemTime(RECONNECT_TIME);
  failAndWait(error);

  expect(reload).not.toHaveBeenCalled();
  expect(setItem).not.toHaveBeenCalled();
});

it('recovers a distinct online chunk error with the same message', () => {
  const offlineError = new Error(CHUNK_MESSAGE);
  failAndWait(offlineError);

  navigator.onLine = true;
  vi.setSystemTime(RECONNECT_TIME);
  failAndWait(offlineError);

  vi.setSystemTime(ONLINE_FAILURE_TIME);
  failAndWait(new Error(CHUNK_MESSAGE));

  vi.setSystemTime(ONLINE_FAILURE_TIME + CHUNK_RECOVERY_WINDOW_MS - 1);
  failAndWait(new Error(CHUNK_MESSAGE));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(setItem.mock.calls).toEqual([
    [CHUNK_RECOVERY_STORAGE_KEY, String(ONLINE_FAILURE_TIME + CHUNK_RECOVERY_DELAY_MS)],
  ]);
});
