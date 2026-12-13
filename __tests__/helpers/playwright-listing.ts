import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const LIST_MAX_BUFFER_BYTES = 256 * 1024 * 1024;
const LIST_TIMEOUT_MS = 120_000;
const PLAYWRIGHT_BIN = join('node_modules', '.bin', 'playwright');
const LIST_ARGUMENTS = ['test', '--list', '--reporter=json'];

export interface ListedTest {
  projectName: string;
}

export interface ListedSuite {
  file: string;
  specs?: Array<{ tests: ListedTest[] }>;
  suites?: ListedSuite[];
}

export interface Listing {
  config: { rootDir: string };
  suites: ListedSuite[];
}

export interface ListRun {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error | undefined;
}

export type RunnerEnv = Record<string, string | undefined>;
export type ListRunner = (env: RunnerEnv) => ListRun;

export function spawnListing(root: string): ListRunner {
  return (env) => {
    const run = spawnSync(join(root, PLAYWRIGHT_BIN), LIST_ARGUMENTS, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: LIST_MAX_BUFFER_BYTES,
      timeout: LIST_TIMEOUT_MS,
      env: { ...process.env, ...env },
    });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, error: run.error };
  };
}

function holdsATest(suite: ListedSuite): boolean {
  return (
    (suite.specs ?? []).some((spec) => spec.tests.length > 0) ||
    (suite.suites ?? []).some(holdsATest)
  );
}

export function parseListing(run: ListRun): Listing {
  if (run.error !== undefined) {
    throw new Error(`playwright --list could not run: ${run.error.message}`);
  }
  if (run.status !== 0) {
    throw new Error(`playwright --list failed with ${run.status}: ${run.stderr}`);
  }
  if (run.stdout.trim() === '') throw new Error('playwright --list printed nothing');
  let parsed: Listing;
  try {
    parsed = JSON.parse(run.stdout) as Listing;
  } catch {
    throw new Error(`playwright --list output is not JSON: ${run.stdout.slice(0, 200)}`);
  }
  if (!(parsed.suites ?? []).some(holdsATest)) {
    throw new Error('playwright --list lists no test, so nothing can be checked against it');
  }
  return parsed;
}

export function listPlaywright(env: RunnerEnv, runner: ListRunner): Listing {
  return parseListing(runner(env));
}
