'use client';

import { recoverFromChunkLoadError } from '@/lib/errors/chunk-load-recovery.client';
import { reportClientError } from '@/lib/errors/report-client-error.client';

const reportedErrors = new WeakSet<Error>();

export function reportGlobalError(error: Error): void {
  if (reportedErrors.has(error)) return;
  reportedErrors.add(error);
  reportClientError('[GlobalError]', error);
  recoverFromChunkLoadError(error);
}
