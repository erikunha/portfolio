import { MS_PER_MINUTE } from '@/lib/time/time';

export const CHUNK_RECOVERY_STORAGE_KEY = 'chunk-recovery-at';
export const CHUNK_RECOVERY_WINDOW_MS = 10 * MS_PER_MINUTE;
export const CHUNK_RECOVERY_DELAY_MS = 4_000;

const CHUNK_ERROR_PATTERN =
  /ChunkLoadError|Failed to load chunk|Loading (?:CSS )?chunk [^\s]+ failed/;

const offlineChunkErrors = new WeakSet<Error>();

function describeError(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return `${error.name} ${error.message}`;
  return '';
}

export function isChunkLoadError(error: unknown): boolean {
  return CHUNK_ERROR_PATTERN.test(describeError(error));
}

function failedOffline(error: unknown): boolean {
  if (error instanceof Error && offlineChunkErrors.has(error)) return true;
  if (window.navigator?.onLine !== false) return false;
  if (error instanceof Error) offlineChunkErrors.add(error);
  return true;
}

function claimRecovery(now: number): boolean {
  try {
    const stamp = Number(window.sessionStorage.getItem(CHUNK_RECOVERY_STORAGE_KEY));
    if (now - stamp < CHUNK_RECOVERY_WINDOW_MS) return false;
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

export function recoverFromChunkLoadError(error: unknown): void {
  if (!isChunkLoadError(error) || failedOffline(error)) return;
  setTimeout(() => {
    if (!failedOffline(error) && claimRecovery(Date.now())) window.location.reload();
  }, CHUNK_RECOVERY_DELAY_MS);
}
