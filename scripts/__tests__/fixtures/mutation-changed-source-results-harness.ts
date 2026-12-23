import { execFile, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

const gate = fileURLToPath(new URL('../../gates/check-mutation-changed.ts', import.meta.url));
const tsconfig = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url));
const modules = fileURLToPath(new URL('../../../node_modules', import.meta.url));
const stryker = fileURLToPath(
  new URL('bin/stryker.js', import.meta.resolve('@stryker-mutator/core/package.json')),
);
const tsx = import.meta.resolve('tsx');
export const timeout = 30_000;
export const arithmetic = 'lib/arithmetic.ts';
export const literalBackslash = 'lib/nested\\arithmetic.ts';
export const slashAlias = 'lib/nested/arithmetic.ts';
const declarationOnly = 'export type Operand = number;';
const dirs: string[] = [];

const runner = `
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { rmSync, writeFileSync } = require('node:fs');
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
writeFileSync(process.env.FIXTURE_MARKER, 'started');
const quiet = process.env.FIXTURE_MODE === 'invalid-json';
const child = spawnSync(process.execPath, [${JSON.stringify(stryker)}, ...process.argv.slice(4), '--concurrency', '1'], { stdio: quiet ? 'ignore' : 'inherit' });
if (process.env.FIXTURE_MODE === 'missing-html') {
  rmSync(join(directory, 'mutation-report.html'));
  process.stderr.write('Unverified child diagnostic for ' + directory + ': 87.0%\\n');
}
if (process.env.FIXTURE_MODE === 'invalid-json') {
  const payload = 'Unverified score 87.0% from ' + directory;
  writeFileSync(join(directory, 'mutation-report.json'), JSON.stringify({ files: { [payload]: {} } }));
}
process.exitCode = child.status ?? 99;
`;

export function fixture({
  changed,
  siblings = [],
  tested,
  mode,
  declaration = false,
}: {
  changed: string[];
  siblings?: string[];
  tested?: string;
  mode?: 'missing-html' | 'invalid-json';
  declaration?: boolean;
}) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'mutation-source-results-'));
  dirs.push(root);
  const cwd = join(root, 'repo');
  const bin = join(root, 'bin');
  const reports = join(root, 'reports');
  const marker = join(root, 'started');
  const summary = join(root, 'summary');
  const output = join(root, 'output');
  for (const dir of [cwd, bin, reports]) mkdirSync(dir);
  const put = (file: string, content: string) => {
    const destination = join(cwd, file);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  };
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      encoding: 'utf8',
    }).trim();
  const commit = () =>
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      'fixture',
    );
  git('init', '-q');
  symlinkSync(modules, join(cwd, 'node_modules'), 'dir');
  put('package.json', '{"type":"module"}');
  put(
    'vitest.config.mjs',
    'export default { test: { include: ["tests/*.test.js"], maxWorkers: 1 } };',
  );
  put(
    'tests/arithmetic.test.js',
    tested
      ? `import { expect, it } from 'vitest';
import { arithmetic } from ${JSON.stringify(`../${tested}`)};
it('checks arithmetic', () => expect(arithmetic(3, 4)).toBe(7));`
      : `import { expect, it } from 'vitest';
it('checks arithmetic', () => expect(3 + 4).toBe(7));`,
  );
  for (const file of [...changed, ...siblings]) put(file, declarationOnly);
  git('add', '--', 'lib', 'tests', 'package.json', 'vitest.config.mjs');
  commit();
  const base = git('rev-parse', 'HEAD');
  for (const file of changed) {
    put(
      file,
      declaration
        ? 'export type Operand = string;'
        : 'export function arithmetic(a: number, b: number) { return a + b; }',
    );
  }
  if (changed.length === 0) put('README.md', 'Arithmetic fixture.');
  git('add', '--', changed.length ? 'lib' : 'README.md');
  commit();
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\n${runner}`, { mode: 0o755 });
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  return new Promise<{
    code: number;
    stdout: string;
    stderr: string;
    summary: string;
    reports: string;
    output: string;
    artifact: string | undefined;
    started: boolean;
  }>((resolve, reject) => {
    execFile(
      process.execPath,
      ['--import', tsx, gate, '--base', base],
      {
        cwd,
        env: {
          ...process.env,
          TSX_TSCONFIG_PATH: tsconfig,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          TMPDIR: reports,
          TSX_DISABLE_CACHE: '1',
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_OUTPUT: output,
          FIXTURE_MARKER: marker,
          FIXTURE_MODE: mode,
        },
      },
      (error, stdout, stderr) => {
        const code = error?.code ?? 0;
        if (typeof code !== 'number') {
          reject(error);
          return;
        }
        const workflowOutput = read(output);
        resolve({
          code,
          stdout,
          stderr,
          summary: read(summary),
          reports,
          output: workflowOutput,
          artifact: workflowOutput.match(/^report-directory=(.+)$/m)?.[1],
          started: existsSync(marker),
        });
      },
    );
  });
}

export function readReportKeys(artifact: string | undefined): string[] {
  if (!artifact) throw new Error('Expected a published report directory');
  const report = JSON.parse(readFileSync(join(artifact, 'mutation-report.json'), 'utf8'));
  return Object.keys(report.files);
}

export function expectUnpublished(result: Awaited<ReturnType<typeof fixture>>) {
  expect(result.code, result.stderr).toBe(2);
  expect(result.stderr).toContain('INFRA');
  for (const channel of ['stdout', 'stderr', 'summary', 'output'] as const) {
    expect
      .soft(result[channel], channel)
      .not.toMatch(/\b\d+\.\d+%|\bFinal mutation score\b|\b\d+\.\d{2}\b/);
    expect.soft(result[channel], channel).not.toContain(result.reports);
  }
  expect(result.summary).not.toContain('| File | Score');
  expect(result.output).toBe('');
  expect(readdirSync(result.reports)).toEqual([]);
}

export function cleanupFixtures() {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}
