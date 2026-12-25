import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts', 'ci', 'lighthouse-ci.ts');
const RECORDING_FAILURE =
  'Runtime error encountered: Something went wrong with recording the trace over your page load. Please run Lighthouse again. (NO_NAVSTART)';
const PAGE_FAILURE =
  'Runtime error encountered: Lighthouse was unable to reliably load the page you requested. (ERRORED_DOCUMENT_REQUEST)';
const LOW_SCORE = '  x  categories.performance failure for minScore assertion';

interface Attempt {
  status: number;
  stderr?: string;
}

const workDirs: string[] = [];

afterEach(() => {
  for (const dir of workDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runWith(attempts: Attempt[], args: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'lighthouse-ci-'));
  workDirs.push(dir);
  const calls = join(dir, 'calls.jsonl');
  writeFileSync(calls, '');
  const lhci = join(dir, 'lhci');
  writeFileSync(
    lhci,
    `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const calls = ${JSON.stringify(calls)};
const attempts = ${JSON.stringify(attempts)};
const index = readFileSync(calls, 'utf8').split('\\n').filter(Boolean).length;
appendFileSync(calls, JSON.stringify(process.argv.slice(2)) + '\\n');
const attempt = attempts[index] ?? { status: 99 };
process.stdout.write('collection ' + (index + 1) + '\\n');
process.stderr.write((attempt.stderr ?? '') + '\\n');
process.exitCode = attempt.status;
`,
  );
  chmodSync(lhci, 0o755);
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ''}` },
  });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    calls: readFileSync(calls, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]),
  };
}

describe('lighthouse-ci', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('collects again when Chrome recorded no navigation, and passes on the new measurement', () => {
    const run = runWith([{ status: 1, stderr: RECORDING_FAILURE }, { status: 0 }]);
    expect(run.status).toBe(0);
    expect(run.calls).toHaveLength(2);
    expect(run.output).toContain('collection 2');
    expect(run.output).toContain('::warning title=Lighthouse recording failed::');
  });

  it('fails when the recording fails in every collection it allows', () => {
    const failure = { status: 1, stderr: RECORDING_FAILURE };
    const run = runWith([failure, failure, failure, { status: 0 }]);
    expect(run.status).toBe(1);
    expect(run.calls).toHaveLength(3);
  });

  it('fails on the first low score, with no second measurement', () => {
    const run = runWith([{ status: 1, stderr: LOW_SCORE }, { status: 0 }]);
    expect(run.status).toBe(1);
    expect(run.calls).toHaveLength(1);
  });

  it('fails on a low score measured after a failed recording', () => {
    const run = runWith([
      { status: 1, stderr: RECORDING_FAILURE },
      { status: 1, stderr: LOW_SCORE },
      { status: 0 },
    ]);
    expect(run.status).toBe(1);
    expect(run.calls).toHaveLength(2);
  });

  it('fails on a page that does not load, with no second measurement', () => {
    const run = runWith([{ status: 1, stderr: PAGE_FAILURE }, { status: 0 }]);
    expect(run.status).toBe(1);
    expect(run.calls).toHaveLength(1);
  });

  it('hands its arguments to lhci autorun in every collection', () => {
    const args = ['--config=lighthouserc.mobile.json'];
    const run = runWith([{ status: 1, stderr: RECORDING_FAILURE }, { status: 0 }], args);
    expect(run.calls).toEqual([
      ['autorun', ...args],
      ['autorun', ...args],
    ]);
  });
});
