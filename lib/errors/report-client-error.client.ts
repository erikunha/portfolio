'use client';

import { buildLogPayload, postLog } from '@/lib/errors/error-bridge.client';

export function reportClientError(
  prefix: string,
  thrown: unknown,
  fallbackStack?: string | null,
): void {
  if (typeof window === 'undefined') return;
  const isObject = Object(thrown) === thrown;
  const error = isObject ? (thrown as Error & { digest?: unknown }) : new Error(String(thrown));
  const stack = isObject ? (error.stack ?? fallbackStack) : (fallbackStack ?? error.stack);
  const digest = 'digest' in error ? error.digest : undefined;
  postLog(
    buildLogPayload(
      `${prefix} ${error.message}`,
      stack ?? undefined,
      typeof digest === 'string' ? digest : undefined,
    ),
  );
}
