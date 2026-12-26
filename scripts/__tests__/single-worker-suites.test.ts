import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 40_000;
const OVERLAP_WINDOW_MS = 1_500;
const REQUESTED_WORKERS = '2';

const ROOT = process.cwd();
const VITEST = join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');

const probe = (lock: string) => `
import { rmSync, writeFileSync } from 'node:fs';

test('holds the shared server alone', async () => {
  writeFileSync(${JSON.stringify(lock)}, '', { flag: 'wx' });
  await new Promise((resolve) => setTimeout(resolve, ${OVERLAP_WINDOW_MS}));
  rmSync(${JSON.stringify(lock)});
  expect(true).toBe(true);
});
`;

async function node(args: string[]): Promise<{ status: number | null; output: string }> {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, VITEST_MAX_WORKERS: REQUESTED_WORKERS },
  });
  const chunks: string[] = [];
  const collect = (chunk: Buffer) => chunks.push(chunk.toString());
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const [status] = (await once(child, 'close')) as [number | null];
  return { status, output: chunks.join('') };
}

describe('a suite that needs one worker', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('runs the Redis files one at a time when the environment asks for more workers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'single-worker-'));
    const config = join(dir, 'vitest.config.mjs');
    const report = join(dir, 'report.json');
    for (const name of ['first', 'second']) {
      writeFileSync(join(dir, `${name}.probe.test.mjs`), probe(join(dir, 'shared-server')));
    }
    writeFileSync(
      config,
      `
import base from ${JSON.stringify(join(ROOT, 'vitest.redis.config.ts'))};

export default {
  ...base,
  root: ${JSON.stringify(dir)},
  test: { ...base.test, globals: true, include: ['*.probe.test.mjs'], globalSetup: [] },
};
`,
    );

    const { output } = await node([
      VITEST,
      'run',
      `--config=${config}`,
      '--reporter=json',
      `--outputFile=${report}`,
    ]);
    const { numPassedTests, numFailedTests } = JSON.parse(readFileSync(report, 'utf8')) as {
      numPassedTests: number;
      numFailedTests: number;
    };
    rmSync(dir, { recursive: true });

    expect({ numPassedTests, numFailedTests }, output).toEqual({
      numPassedTests: 2,
      numFailedTests: 0,
    });
  });

  it('gives the Stryker runner the one worker it asks Vitest for', async () => {
    const stryker = pathToFileURL(join(ROOT, 'stryker.config.mjs')).href;

    const { status, output } = await node([
      '--input-type=module',
      '--eval',
      `
await import(${JSON.stringify(stryker)});
const { createVitest } = await import('vitest/node');
const vitest = await createVitest('test', { config: false, maxWorkers: 1, watch: false });
process.stdout.write('workers=' + vitest.config.maxWorkers);
await vitest.close();
`,
    ]);

    expect(output).toContain('workers=1');
    expect(status).toBe(0);
  });
});
