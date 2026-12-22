#!/usr/bin/env tsx

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolveServerPort } from './free-port';

const LINKS_FEED_FIXTURE_ENV = 'E2E_LINKS_FEED_FIXTURE';
const LINKS_FEED_FIXTURE_PATH = 'tests/e2e/fixtures/links-feed.json';
const SKIP_BUILD = process.argv.includes('--skip-build');
const PORT = await resolveServerPort();
const BASE_URL = `http://localhost:${PORT}`;

const SIGINT_EXIT_CODE = 130;
const SIGTERM_EXIT_CODE = 143;
const MS_PER_SECOND = 1000;
const WALL_CLOCK_LIMIT_SECONDS = 300;
const LABEL_COLUMN_WIDTH = 35;
const TAG_COLUMN_WIDTH = 12;

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
};

const log = (s: string) => process.stdout.write(`${s}\n`);
const step = (s: string) => log(`\n${C.bold}[gates:runtime]${C.reset} ${s}...`);
const pass = (s: string) => log(`${C.green}  ✓${C.reset} ${s}`);
const skipStep = (s: string) => log(`${C.yellow}  - ${s}${C.reset}`);

log(`\n${C.bold}[gates:runtime] Server-dependent quality gates${C.reset}\n`);

let server: ChildProcess | null = null;
const gateChildren: ChildProcess[] = [];
let exitCode = 0;
let advisoryFailed = false;

function terminate(child: ChildProcess): void {
  try {
    child.kill('SIGTERM');
    // biome-ignore lint/suspicious/noEmptyBlockStatements: a child that already exited makes kill throw, and cleanup has nothing left to stop
  } catch {}
}

function cleanup() {
  for (const child of gateChildren.splice(0)) {
    if (child.pid == null) {
      terminate(child);
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        terminate(child);
      }
    }
  }
  if (server) {
    terminate(server);
    server = null;
  }
}

process.on('exit', cleanup);
process.on('SIGINT', () => {
  cleanup();
  process.exit(SIGINT_EXIT_CODE);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(SIGTERM_EXIT_CODE);
});

function run(
  label: string,
  file: string,
  args: string[],
  env?: Record<string, string | undefined>,
) {
  step(label);
  execFileSync(file, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  pass(label);
}

interface GateResult {
  label: string;
  advisory: boolean;
  passed: boolean;
  durationMs: number;
  output: string;
}

interface Gate {
  label: string;
  isAdvisory: boolean;
  file: string;
  args: string[];
  env?: Record<string, string | undefined>;
}

function spawnGate({ label, isAdvisory, file, args, env }: Gate): Promise<GateResult> {
  const start = Date.now();
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const child = spawn(file, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: env ? { ...process.env, ...env } : process.env,
      detached: true,
    });
    gateChildren.push(child);
    log(`  → ${label}`);
    child.stdout.on('data', (d: Buffer) => {
      chunks.push(d);
    });
    child.stderr.on('data', (d: Buffer) => {
      chunks.push(d);
    });
    child.on('error', (err) => {
      const ei = gateChildren.indexOf(child);
      if (ei !== -1) gateChildren.splice(ei, 1);
      resolve({
        label,
        advisory: isAdvisory,
        passed: false,
        durationMs: Date.now() - start,
        output: err.message,
      });
    });
    child.on('close', (code) => {
      const ci = gateChildren.indexOf(child);
      if (ci !== -1) gateChildren.splice(ci, 1);
      resolve({
        label,
        advisory: isAdvisory,
        passed: code === 0,
        durationMs: Date.now() - start,
        output: Buffer.concat(chunks).toString(),
      });
    });
  });
}

if (SKIP_BUILD) {
  if (!existsSync('.next')) {
    process.stderr.write(
      `${C.red}--skip-build: .next/ not found. Run without the flag first.${C.reset}\n`,
    );
    process.exit(1);
  }
  skipStep('Build skipped (--skip-build). Using existing .next/');
} else {
  run('Build', 'pnpm', ['build'], {
    DEPLOY_SALT: 'local-gates',
    [LINKS_FEED_FIXTURE_ENV]: LINKS_FEED_FIXTURE_PATH,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? '',
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL ?? '',
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN ?? '',
    RESEND_API_KEY: process.env.RESEND_API_KEY ?? '',
  });
}

step('Starting production server');
server = spawn('pnpm', ['start'], {
  env: { ...process.env, DEPLOY_SALT: 'local-gates', PORT: String(PORT) },
  stdio: 'pipe',
});
server.on('error', (err) => {
  process.stderr.write(`${C.red}Server failed to start: ${err.message}${C.reset}\n`);
  cleanup();
  process.exit(1);
});

run('Wait for server', 'npx', ['--yes', 'wait-on', BASE_URL, '--timeout', '30000']);

step('Running post-build gates in parallel');

const lhciDesktopPromise = spawnGate({
  label: 'Lighthouse CI, desktop',
  isAdvisory: true,
  file: 'pnpm',
  args: [
    'exec',
    'lhci',
    'autorun',
    `--collect.url=${BASE_URL}`,
    '--upload.target=filesystem',
    '--upload.outputDir=.lhci-local/desktop',
  ],
});
const lhciMobilePromise = lhciDesktopPromise.then(() =>
  spawnGate({
    label: 'Lighthouse CI, mobile',
    isAdvisory: true,
    file: 'pnpm',
    args: [
      'exec',
      'lhci',
      'autorun',
      '--config=lighthouserc.mobile.json',
      `--collect.url=${BASE_URL}`,
      '--upload.target=filesystem',
      '--upload.outputDir=.lhci-local/mobile',
    ],
  }),
);

const gatePromises = [
  lhciDesktopPromise,
  lhciMobilePromise,
  spawnGate({
    label: 'axe-core a11y scan',
    isAdvisory: false,
    file: 'pnpm',
    args: [
      'playwright',
      'test',
      'tests/a11y',
      '--project=chromium',
      '--output=.playwright-results/axe',
    ],
    env: { E2E_BASE_URL: BASE_URL },
  }),
  spawnGate({
    label: 'E2E functional, chromium',
    isAdvisory: false,
    file: 'pnpm',
    args: [
      'playwright',
      'test',
      '--project=chromium',
      'tests/e2e/journeys/cross-cutting.spec.ts',
      'tests/e2e/contracts/observability-smoke.spec.ts',
      '--output=.playwright-results/e2e',
    ],
    env: { E2E_BASE_URL: BASE_URL },
  }),
];

const timeoutPromise = new Promise<never>((_, reject) =>
  setTimeout(
    () => reject(new Error(`gates:runtime exceeded ${WALL_CLOCK_LIMIT_SECONDS}s wall-clock limit`)),
    WALL_CLOCK_LIMIT_SECONDS * MS_PER_SECOND,
  ),
);

let results: PromiseSettledResult<GateResult>[];
try {
  results = (await Promise.race([
    Promise.allSettled(gatePromises),
    timeoutPromise,
  ])) as PromiseSettledResult<GateResult>[];
} catch (err) {
  process.stderr.write(
    `${C.red}${C.bold}[gates:runtime] ${err instanceof Error ? err.message : String(err)}${C.reset}\n`,
  );
  cleanup();
  process.exit(1);
}

for (const r of results) {
  if (r.status === 'fulfilled' && r.value.output.trim()) {
    process.stdout.write(r.value.output);
  } else if (r.status === 'rejected') {
    process.stderr.write(`${C.red}[gates:runtime] Gate crashed: ${r.reason}${C.reset}\n`);
  }
}

log(`\n${C.bold}[gates:runtime] Post-build gate results:${C.reset}`);
for (const r of results) {
  if (r.status === 'rejected') {
    process.stderr.write(
      `${C.red}  ✗${C.reset} [gate crashed]                      (blocking)   - ${String(r.reason)}\n`,
    );
    exitCode = 1;
    continue;
  }
  const { label, advisory: isAdvisory, passed, durationMs } = r.value;
  const icon = passed ? `${C.green}  ✓` : `${C.red}  ✗`;
  const tag = isAdvisory ? '(advisory)' : '(blocking)';
  log(
    `${icon}${C.reset} ${label.padEnd(LABEL_COLUMN_WIDTH)} ${tag.padEnd(TAG_COLUMN_WIDTH)} ${(durationMs / MS_PER_SECOND).toFixed(1)}s`,
  );
  if (!passed) {
    if (isAdvisory) {
      advisoryFailed = true;
    } else {
      exitCode = 1;
    }
  }
}

cleanup();

if (exitCode === 0) {
  if (advisoryFailed) {
    log(
      `\n${C.green}${C.bold}[gates:runtime] All blocking runtime gates passed.${C.reset} ` +
        `${C.yellow}LHCI advisory did not pass locally (see above), CI's perf gate is authoritative.${C.reset}\n`,
    );
  } else {
    log(`\n${C.green}${C.bold}[gates:runtime] All runtime gates passed.${C.reset}\n`);
  }
} else {
  process.stderr.write(
    `\n${C.red}${C.bold}[gates:runtime] One or more runtime gates failed. Fix before pushing.${C.reset}\n\n`,
  );
}

process.exit(exitCode);
