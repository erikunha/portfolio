import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const SHARED_WORKER_TIMEOUT_MS = 120_000;

const FIXTURE_NAMES = ['first', 'second'] as const;
const WORKER_LOG = 'workers.log';
const WORKER_RECORDER = 'record-worker.ts';

interface SharedWorkerFixture {
  environment: 'jsdom' | 'node';
  setupFiles: readonly string[];
  test: string;
  modules?: Record<string, string>;
}

export interface SharedWorkerRun {
  exitCode: number | null;
  output: string;
  workers: string[];
}

function writeFixture(dir: string, fixture: SharedWorkerFixture): void {
  const repoRoot = process.cwd();
  const workerLog = join(dir, WORKER_LOG);
  symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));
  writeFileSync(workerLog, '');
  writeFileSync(
    join(dir, WORKER_RECORDER),
    `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(workerLog)}, \`\${process.pid}\\n\`);
`,
  );
  for (const [name, body] of Object.entries(fixture.modules ?? {})) {
    writeFileSync(join(dir, name), body);
  }
  for (const name of FIXTURE_NAMES) {
    writeFileSync(join(dir, `${name}.fixture.test.ts`), fixture.test);
  }
  const test = {
    include: ['*.fixture.test.ts'],
    environment: fixture.environment,
    isolate: false,
    fileParallelism: false,
    setupFiles: [
      join(dir, WORKER_RECORDER),
      ...fixture.setupFiles.map((file) => join(repoRoot, file)),
    ],
  };
  writeFileSync(
    join(dir, 'vitest.fixture.config.ts'),
    `import { defineConfig } from 'vitest/config';
export default defineConfig({ test: ${JSON.stringify(test)} });
`,
  );
}

export function runTwiceInOneWorker(fixture: SharedWorkerFixture): Promise<SharedWorkerRun> {
  const dir = mkdtempSync(join(tmpdir(), 'shared-worker-'));
  writeFixture(dir, fixture);
  const vitestBin = join(process.cwd(), 'node_modules/vitest/vitest.mjs');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [vitestBin, 'run', '--config', join(dir, 'vitest.fixture.config.ts'), '--root', dir],
      { cwd: dir, env: { ...process.env, GITHUB_ACTIONS: '' }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let output = '';
    const collect = (chunk: Buffer): void => {
      output += chunk;
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', reject);
    child.on('close', (exitCode) => {
      const workers = readFileSync(join(dir, WORKER_LOG), 'utf8').split('\n').filter(Boolean);
      resolve({ exitCode, output, workers });
    });
  });
}
