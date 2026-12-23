'use client';

import { buildLogPayload, postLog } from '@/lib/errors/error-bridge.client';

export function reportClientError(
  prefix: string,
  error: Error,
  fallbackStack?: string | null,
): void {
  if (typeof window === 'undefined') return;
  const { digest } = error as { digest?: unknown };
  postLog(
    buildLogPayload(
      `${prefix} ${error.message}`,
      error.stack ?? fallbackStack ?? undefined,
      typeof digest === 'string' ? digest : undefined,
    ),
  );
}
