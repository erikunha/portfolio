import 'server-only';
import { after } from 'next/server';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';

const REQUEST_CONTEXT = Symbol.for('@next/request-context');

type PlatformRequestContext = {
  get(): { waitUntil?: (promise: Promise<unknown>) => void } | undefined;
};

async function runGuarded(task: () => Promise<void>): Promise<void> {
  try {
    await task();
  } catch (taskErr) {
    log.error('after-response task failed', { error: describeError(taskErr) });
  }
}

function keptAlive(running: Promise<void>): boolean {
  const platform = (globalThis as { [REQUEST_CONTEXT]?: PlatformRequestContext })[REQUEST_CONTEXT];
  const context = platform?.get();
  if (!context?.waitUntil) return false;
  context.waitUntil(running);
  return true;
}

export function afterResponse(
  task: () => Promise<void>,
): { unattached: Promise<void> } | undefined {
  try {
    after(() => runGuarded(task));
    return undefined;
  } catch {
    const running = runGuarded(task);
    return keptAlive(running) ? undefined : { unattached: running };
  }
}
