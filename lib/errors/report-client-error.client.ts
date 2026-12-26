'use client';

import { buildLogPayload, postLog } from '@/lib/errors/error-bridge.client';
import { attempt, readText } from '@/lib/errors/read-thrown';

const UNREADABLE = '[unreadable]';

function textOf(thrown: unknown): string {
  if (Object(thrown) !== thrown) return String(thrown);
  return (
    readText(thrown, 'message') ??
    attempt(() => Object.prototype.toString.call(thrown)) ??
    UNREADABLE
  );
}

export function reportClientError(
  prefix: string,
  thrown: unknown,
  fallbackStack?: string | null,
): void {
  if (typeof window === 'undefined') return;
  postLog(
    buildLogPayload(
      `${prefix} ${textOf(thrown)}`,
      readText(thrown, 'stack') ?? fallbackStack ?? undefined,
      readText(thrown, 'digest'),
    ),
  );
}
