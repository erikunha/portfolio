import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { nativeMutationReportWriter } from './fixtures/native-mutation-report.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const NOISE_LINES = 200;
const MAX_PRINTED_LINES = 40;
const MAX_PRINTED_CHARS = 9000;
const HUGE_LINE_CHARS = 100_000;
const gate = fileURLToPath(new URL('../gates/check-mutation-changed.ts', import.meta.url));
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const tsx = import.meta.resolve('tsx');
const changed = 'lib/subject.ts';
const source = 'export const sum = (a: number, b: number) => a + b;\n';
const stdoutReason = 'ERROR Stryker There were failed tests in the initial test run.';
const stderrReason = 'Error: Something broke the Stryker process';
const dirs: string[] = [];

interface FakeRun {
  stdout?: string;
  stderr?: string;
  exit?: number;
  signal?: NodeJS.Signals;
  mutantStatus?: 'Killed' | 'Survived';
}

const fakeStryker = `#!${process.execPath}
const { existsSync, readFileSync, writeFileSync, writeSync } = require('node:fs');
const { join } = require('node:path');
${nativeMutationReportWriter}
const fake = JSON.parse(process.env.FAKE_STRYKER);
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
const file = ${JSON.stringify(changed)};
async function main() {
  if (fake.stdout) writeSync(1, fake.stdout.replace('{run}', directory).replace('{tmp}', process.env.TMPDIR).replace('{repo}', process.cwd()));
  if (fake.stderr) writeSync(2, fake.stderr);
  if (fake.mutantStatus) {
    writeFileSync(join(directory, 'mutation-plan.json'), JSON.stringify({ files: [file], mutants: [{ file, id: '0' }] }));
    await writeNativeMutationReports(directory, {
      schemaVersion: '1.0',
      thresholds: { high: 80, low: 65 },
      files: { [file]: { language: 'typescript', source: readFileSync(file, 'utf8'), mutants: [{
        id: '0', status: fake.mutantStatus, coveredBy: ['0'], testsCompleted: 1,
        mutatorName: 'ArithmeticOperator', replacement: 'a - b',
        location: { start: { line: 1, column: 46 }, end: { line: 1, column: 51 } },
      }] } },
    });
  }
  if (fake.signal) process.kill(process.pid, fake.signal);
  else process.exit(fake.exit ?? 0);
}
main();
`;

function runGate(fake: FakeRun) {
  const cwd = mkdtempSync(join(tmpdir(), 'mutation-output-test-'));
  dirs.push(cwd);
  const bin = join(cwd, 'bin');
  const runs = join(cwd, 'tmp');
  for (const path of [bin, runs, join(cwd, 'lib')]) mkdirSync(path);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.test',
        ...args,
      ],
      { cwd, stdio: 'pipe', encoding: 'utf8' },
    ).trim();
  git('init', '-q');
  writeFileSync(join(cwd, changed), 'export type Value = number;\n');
  git('add', 'lib');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(join(cwd, changed), source);
  git('commit', '-qam', 'change');
  writeFileSync(join(bin, 'pnpm'), fakeStryker, { mode: 0o755 });
  const outputPath = join(cwd, 'github-output');
  return new Promise<{ code: number; stdout: string; stderr: string; kept: string[] }>(
    (resolve, reject) => {
      execFile(
        process.execPath,
        ['--import', tsx, gate, '--base', base],
        {
          cwd,
          env: {
            ...process.env,
            TSX_TSCONFIG_PATH: tsconfig,
            PATH: `${bin}${delimiter}${process.env.PATH}`,
            TMPDIR: runs,
            GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
            GITHUB_OUTPUT: outputPath,
            FAKE_STRYKER: JSON.stringify(fake),
          },
        },
        (error, stdout, stderr) => {
          const code = error?.code ?? 0;
          if (typeof code !== 'number') {
            reject(error);
            return;
          }
          let kept: string[] = [];
          try {
            const directory = readFileSync(outputPath, 'utf8').match(/^report-directory=(.+)$/m);
            kept = directory?.[1] ? readdirSync(directory[1]).sort() : [];
          } catch {
            kept = [];
          }
          resolve({ code, stdout, stderr, kept });
        },
      );
    },
  );
}

const noise = Array.from({ length: NOISE_LINES }, (_, index) => `noise line ${index}`).join('\n');

function strykerLines(stderr: string): string[] {
  return stderr.split('\n').filter((line) => line.startsWith('  | '));
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('changed-file mutation run output', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('prints why Stryker stopped when it leaves no report', async () => {
    const result = await runGate({
      stdout: `${noise}\n\u001b[31m${stdoutReason}\u001b[39m\n`,
      stderr: `::error::${stderrReason}\n`,
      exit: 1,
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('mutation-report.json must be a nonempty regular file');
    expect(strykerLines(result.stderr).slice(-2)).toEqual([
      `  | ${stdoutReason}`,
      `  | ::error::${stderrReason}`,
    ]);
    expect(strykerLines(result.stderr)).toHaveLength(MAX_PRINTED_LINES);
    expect(result.stderr).not.toContain('noise line 0\n');
  });

  it('keeps the reason but withholds scores and temp paths of an unverified run', async () => {
    const result = await runGate({
      stdout: `${stdoutReason}\nFinal mutation score of 87.00 in {run}: 87.5%\n`,
      exit: 1,
    });

    expect(result.code).toBe(2);
    expect(strykerLines(result.stderr)).toEqual([
      `  | ${stdoutReason}`,
      expect.stringMatching(
        /^ {2}\| \[withheld\] of \[withheld\] in <tmp>\/stryker-changed-\w+: \[withheld\]$/,
      ),
    ]);
  });

  it('withholds the repository folder and the unresolved temp folder', async () => {
    const result = await runGate({
      stdout: 'at {repo}/.stryker-changed-a/b.ts\nin {tmp}/c.ts\n',
      exit: 1,
    });

    expect(strykerLines(result.stderr)).toEqual([
      '  | at <repo>/.stryker-changed-a/b.ts',
      '  | in <tmp>/c.ts',
    ]);
  });

  it('bounds the printed output when Stryker writes one huge line', async () => {
    const result = await runGate({
      stdout: `${'x'.repeat(HUGE_LINE_CHARS)}${stdoutReason}\n`,
      exit: 1,
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain(stdoutReason);
    expect(result.stderr.length).toBeLessThan(MAX_PRINTED_CHARS);
  });

  it('prints the output when a signal stops Stryker', async () => {
    const result = await runGate({ stdout: `${stdoutReason}\n`, signal: 'SIGKILL' });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Stryker stopped with SIGKILL');
    expect(strykerLines(result.stderr)).toEqual([`  | ${stdoutReason}`]);
  });

  it('prints the output when a completed run is below the threshold', async () => {
    const result = await runGate({
      stdout: `${stdoutReason}\n`,
      mutantStatus: 'Survived',
      exit: 1,
    });

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('below the 65% break threshold');
    expect(strykerLines(result.stderr)).toEqual([`  | ${stdoutReason}`]);
    expect(result.kept).toEqual(['mutation-report.html', 'mutation-report.json']);
  });

  it('stays quiet and keeps only the reports after a passing run', async () => {
    const result = await runGate({ stdout: `${stdoutReason}\n`, mutantStatus: 'Killed' });

    expect(result.code, result.stderr).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain(stdoutReason);
    expect(result.kept).toEqual(['mutation-report.html', 'mutation-report.json']);
  });
});
