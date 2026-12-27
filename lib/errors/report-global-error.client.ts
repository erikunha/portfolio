'use client';

import { attempt } from '@/lib/errors/read-thrown';
import { reportClientError } from '@/lib/errors/report-client-error.client';
import type { GlobalReportHolder } from '@/lib/errors/request-global-report.client';

const reportedObjects = new WeakSet<object>();
const reportedPrimitives = new Set<unknown>();

export function reportGlobalError(thrown: unknown): void {
  const isObject = Object(thrown) === thrown;
  const seen = isObject ? reportedObjects.has(thrown as object) : reportedPrimitives.has(thrown);
  if (seen) return;
  if (isObject) reportedObjects.add(thrown as object);
  else reportedPrimitives.add(thrown);
  reportClientError('[GlobalError]', thrown);
}

attempt(() => {
  (globalThis as GlobalReportHolder).reportGlobalError = reportGlobalError;
});
