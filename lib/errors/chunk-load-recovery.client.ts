import { attempt } from '@/lib/errors/read-thrown';
import type {
  ChunkRecovery,
  ChunkRecoveryHolder,
} from '@/lib/errors/request-chunk-recovery.client';
import { MS_PER_MINUTE } from '@/lib/time/time';

export const CHUNK_RECOVERY_STORAGE_KEY = 'chunk-recovery-at';
export const CHUNK_RECOVERY_WINDOW_MS = 10 * MS_PER_MINUTE;

const FAILED_CHUNK_PATTERN =
  /^(?:Uncaught ChunkLoadError: )?Failed to load chunk (\/_next\/static\/(?!\S*(?:\.\.|%2))\S+)/;
const PROBE_TIMEOUT_MS = 5_000;
const HTTP_NOT_FOUND = 404;
const HTTP_GONE = 410;
const WORK_ON_SCREEN = '.shell-line-prompt,.contact-success,.ctz[data-picked]';

let leaving = false;
let asks = 0;

globalThis.addEventListener?.('pageshow', () => {
  leaving = false;
});
globalThis.navigation?.addEventListener('navigate', ({ destination }) => {
  leaving = !destination.sameDocument;
});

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

function holdsReaderWork(): boolean {
  if (window.document.querySelectorAll(WORK_ON_SCREEN).length > 0) return true;
  const fields = window.document.querySelectorAll<HTMLInputElement>(
    'input:not([type=hidden],[type=checkbox],[type=radio]),textarea',
  );
  return Array.from(fields).some((field) => field.value !== '');
}

async function reloadIfGone(address: string, onStays?: () => void, asked?: boolean): Promise<void> {
  const asksBefore = asks;
  const { status } = await fetch(address, {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  const gone = status === HTTP_NOT_FOUND || status === HTTP_GONE;
  if (!gone || leaving) return;
  const mayReload = !asked && asks === asksBefore && !holdsReaderWork();
  if (mayReload && claimRecovery(Date.now())) window.location.reload();
  else onStays?.();
}

export const recoverFromChunkLoadError: ChunkRecovery = (error, onStays, asked) => {
  if (asked) asks += 1;
  const address = attempt(() => {
    const message = error instanceof Error ? error.message : error;
    return typeof message === 'string' ? FAILED_CHUNK_PATTERN.exec(message)?.[1] : undefined;
  });
  if (address) reloadIfGone(address, onStays, asked).catch(() => undefined);
};

(globalThis as ChunkRecoveryHolder).recoverChunk = recoverFromChunkLoadError;
