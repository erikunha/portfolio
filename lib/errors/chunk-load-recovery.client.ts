import { attempt } from '@/lib/errors/read-thrown';
import { MS_PER_MINUTE } from '@/lib/time/time';

export const CHUNK_RECOVERY_STORAGE_KEY = 'chunk-recovery-at';
export const CHUNK_RECOVERY_WINDOW_MS = 10 * MS_PER_MINUTE;

const FAILED_CHUNK_PATTERN =
  /^(?:(?:Uncaught )?ChunkLoadError: )?Failed to load chunk (\/_next\/static\/\S+)/;
const PROBE_TIMEOUT_MS = 5_000;
const BUILD_ASSET_PATH = '/_next/static/';
const HTTP_NOT_FOUND = 404;
const HTTP_GONE = 410;

let leaving = false;

globalThis.addEventListener?.('pageshow', () => {
  leaving = false;
});
globalThis.navigation?.addEventListener('navigate', ({ destination, downloadRequest }) => {
  if (!destination.sameDocument && downloadRequest === null) {
    leaving = destination.url.startsWith('http');
  }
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

async function reloadIfGone(address: string): Promise<void> {
  const { location } = window;
  const url = new URL(address, location.origin);
  if (!url.pathname.startsWith(BUILD_ASSET_PATH)) return;
  const { status } = await fetch(url, {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  const gone = status === HTTP_NOT_FOUND || status === HTTP_GONE;
  if (gone && !leaving && claimRecovery(Date.now())) {
    location.reload();
  }
}

export function recoverFromChunkLoadError(error: unknown): void {
  const address = attempt(() => {
    const message = error instanceof Error ? error.message : error;
    return typeof message === 'string' ? FAILED_CHUNK_PATTERN.exec(message)?.[1] : undefined;
  });
  if (address) reloadIfGone(address).catch(() => undefined);
}
