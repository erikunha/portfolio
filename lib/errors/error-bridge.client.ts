'use client';

import { recoverFromChunkLoadError } from '@/lib/errors/chunk-load-recovery.client';
import { readText } from '@/lib/errors/read-thrown';
import { MAX_MESSAGE_LENGTH, MAX_STACK_LENGTH } from '@/lib/errors/report-limits';
import { RETRY_AFTER_HEADER } from '@/lib/http/stream-protocol';
import { MS_PER_MINUTE, MS_PER_SECOND } from '@/lib/time/time';

const DEDUP_TAIL_MS = 100;
const BACKOFF_BASE_SECONDS = 5;
const BACKOFF_MAX_MINUTES = 5;
export const MAX_DEDUP_SIZE = 100;
export const MAX_REPORTS_PER_SESSION = 200;
export const BACKOFF_BASE_MS = BACKOFF_BASE_SECONDS * MS_PER_SECOND;
export const BACKOFF_MAX_MS = BACKOFF_MAX_MINUTES * MS_PER_MINUTE;

const BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');

type BridgeState = {
  recentEmissions: Map<string, number>;
  listening: boolean;
  reported: number;
  failures: number;
  blockedUntil: number;
};

type BridgeWindow = Window & { [key: symbol]: BridgeState | undefined };

type Payload = {
  level: 'error' | 'warn';
  message: string;
  stack?: string;
  url?: string;
  ts: string;
  release?: string | undefined;
  motion?: string | undefined;
  vw?: number;
  digest?: string | undefined;
};

export type LogPayload = Payload;

export function buildLogPayload(
  message: string,
  stack: string | undefined,
  digest?: string,
): LogPayload {
  const browser = typeof window !== 'undefined';
  return {
    level: 'error',
    message: message.slice(0, MAX_MESSAGE_LENGTH),
    ...(stack !== undefined && { stack: stack.slice(0, MAX_STACK_LENGTH) }),
    url: browser ? window.location.origin + window.location.pathname : '',
    ts: new Date().toISOString(),
    // biome-ignore lint/style/noProcessEnv: next.config.ts inlines RELEASE into the client bundle at build, which needs the literal process.env.RELEASE, and the client closure must not import the zod env schema
    release: process.env.RELEASE,
    ...(browser && {
      motion: document.body?.dataset.motion,
      vw: window.innerWidth,
    }),
    digest,
  };
}

function getBridgeState(win: Window): BridgeState {
  const target = win as BridgeWindow;
  const existing = target[BRIDGE_STATE_KEY];
  if (existing) return existing;
  const created: BridgeState = {
    recentEmissions: new Map<string, number>(),
    listening: false,
    reported: 0,
    failures: 0,
    blockedUntil: 0,
  };
  target[BRIDGE_STATE_KEY] = created;
  return created;
}

function shouldEmit(state: BridgeState, key: string): boolean {
  const now = Date.now();
  const last = state.recentEmissions.get(key);
  if (last !== undefined && now - last < DEDUP_TAIL_MS) return false;
  if (state.recentEmissions.size >= MAX_DEDUP_SIZE) {
    const oldest = state.recentEmissions.keys().next().value;
    if (oldest !== undefined) state.recentEmissions.delete(oldest);
  }
  state.recentEmissions.set(key, now);
  for (const [k, ts] of state.recentEmissions) {
    if (now - ts > DEDUP_TAIL_MS) state.recentEmissions.delete(k);
  }
  return true;
}

function retryAfterMs(res: Response | undefined): number {
  const seconds = Number(res?.headers.get(RETRY_AFTER_HEADER));
  return Number.isFinite(seconds) ? seconds * MS_PER_SECOND : 0;
}

function penalize(state: BridgeState, res: Response | undefined): void {
  state.failures += 1;
  const wait = Math.min(BACKOFF_BASE_MS * 2 ** (state.failures - 1), BACKOFF_MAX_MS);
  state.blockedUntil = Date.now() + Math.max(wait, retryAfterMs(res));
}

export function postLog(payload: Payload): void {
  if (typeof window === 'undefined') return;
  const state = getBridgeState(window);
  if (state.reported >= MAX_REPORTS_PER_SESSION || Date.now() < state.blockedUntil) return;
  state.reported += 1;
  fetch('/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  })
    .then((res) => {
      if (res.ok) state.failures = 0;
      else penalize(state, res);
    })
    .catch(() => penalize(state, undefined));
}

function report(state: BridgeState, message: string, stack: string | undefined): void {
  if (shouldEmit(state, `${message}|${stack ?? ''}`)) postLog(buildLogPayload(message, stack));
}

function errorStack(value: unknown): string | undefined {
  return value instanceof Error ? readText(value, 'stack') : undefined;
}

function handleError(state: BridgeState, event: ErrorEvent): void {
  report(state, event.message ?? 'unknown error', errorStack(event.error));
  recoverFromChunkLoadError(event.error ?? event.message);
}

function handleRejection(state: BridgeState, event: PromiseRejectionEvent): void {
  const reason = event.reason;
  const reasonText = typeof reason === 'string' ? reason : 'unhandled promise rejection';
  const message = (reason instanceof Error ? readText(reason, 'message') : undefined) ?? reasonText;
  report(state, message, errorStack(reason));
  recoverFromChunkLoadError(reason);
}

function install(win: Window): void {
  const state = getBridgeState(win);
  if (state.listening) return;
  state.listening = true;
  win.addEventListener('error', (event) => {
    handleError(state, event);
  });
  win.addEventListener('unhandledrejection', (event) => {
    handleRejection(state, event);
  });
}

if (typeof window !== 'undefined') {
  install(window);
}
