import { type ChildProcess, spawn } from 'node:child_process';
import { join } from 'node:path';
import { ephemeralPort } from '../ci/free-port';
import type { HeaderEntry } from './normalize';

export interface ServerSession {
  baseUrl: string;
  stop: () => Promise<void>;
}

export interface Fetched {
  status: number;
  headers: HeaderEntry[];
  body: Buffer;
}

export interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

const NEXT_BIN = 'node_modules/next/dist/bin/next';
const LOOPBACK = '127.0.0.1';
const DEPLOY_SALT = 'local-gates';
const READY_TIMEOUT_MS = 60_000;
const READY_POLL_MS = 250;
const READY_PROBE_POLLS = 4;
const READY_PROBE_TIMEOUT_MS = READY_POLL_MS * READY_PROBE_POLLS;
const STOP_TIMEOUT_MS = 5000;
const READY_PATH = '/api/healthz';
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function untilReady(baseUrl: string, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`next start exited with ${child.exitCode}`);
    try {
      await fetch(`${baseUrl}${READY_PATH}`, {
        signal: AbortSignal.timeout(READY_PROBE_TIMEOUT_MS),
      });
      return;
    } catch {
      await wait(READY_POLL_MS);
    }
  }
  throw new Error(`next start did not answer within ${READY_TIMEOUT_MS} ms`);
}

function stopper(child: ChildProcess): () => Promise<void> {
  return () =>
    new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      const force = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS);
      child.once('exit', () => {
        clearTimeout(force);
        resolve();
      });
      child.kill('SIGTERM');
    });
}

export async function startServer(root: string): Promise<ServerSession> {
  const port = await ephemeralPort();
  const child = spawn(
    process.execPath,
    [join(root, NEXT_BIN), 'start', '-p', String(port), '-H', LOOPBACK],
    {
      cwd: root,
      env: { ...process.env, DEPLOY_SALT, PORT: String(port) },
      stdio: 'ignore',
    },
  );
  const session = { baseUrl: `http://${LOOPBACK}:${port}`, stop: stopper(child) };
  try {
    await untilReady(session.baseUrl, child);
  } catch (error) {
    await session.stop();
    throw error;
  }
  return session;
}

export async function fetchPath(
  baseUrl: string,
  path: string,
  init: FetchInit = {},
): Promise<Fetched> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(DEFAULT_REQUEST_TIMEOUT_MS),
  });
  return {
    status: response.status,
    headers: [...response.headers.entries()],
    body: Buffer.from(await response.arrayBuffer()),
  };
}
