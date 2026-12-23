import 'server-only';
import { after } from 'next/server';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';

function runGuarded(task: () => Promise<void>): Promise<void> {
  return task().catch((taskErr: unknown) => {
    log.error('after-response task failed', { error: describeError(taskErr) });
  });
}

function rethrow(err: unknown): never {
  throw err;
}

export function afterResponse(task: () => Promise<void>): void {
  try {
    after(() => runGuarded(task));
  } catch {
    runGuarded(task).catch(rethrow);
  }
}
