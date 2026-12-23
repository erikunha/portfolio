import { execFile, execFileSync } from 'node:child_process';
import {
  copyFileSync,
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
import { afterEach, describe, expect, it } from 'vitest';
import { type PlannedPart, splitSource } from '@/scripts/gates/mutation-changed-split.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const script = (name: string) => fileURLToPath(new URL(`../gates/${name}`, import.meta.url));
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const tsx = import.meta.resolve('tsx/esm');
const modules = fileURLToPath(new URL('../../node_modules', import.meta.url));
const stryker = fileURLToPath(
  new URL('bin/stryker.js', import.meta.resolve('@stryker-mutator/core/package.json')),
);
const calculator = [
  'export function add(a: number, b: number) {',
  '  return a + b;',
  '}',
  '',
  'export function twice(a: number) {',
  '  return a * 2;',
  '}',
].join('\n');
const realRunner = `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const args = [${JSON.stringify(stryker)}, ...process.argv.slice(4), '--concurrency', '1'];
process.exitCode = spawnSync(process.execPath, args, { stdio: 'inherit' }).status ?? 99;
`;
const dirs: string[] = [];

function workspace() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'mutation-part-test-'));
  dirs.push(root);
  const cwd = join(root, 'repo');
  const bin = join(root, 'bin');
  const temp = join(root, 'tmp');
  for (const directory of [cwd, bin, temp]) mkdirSync(directory);
  writeFileSync(join(bin, 'pnpm'), realRunner, { mode: 0o755 });
  const put = (path: string, content: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  let runs = 0;
  const run = (name: string, args: string[], env: Record<string, string> = {}) => {
    runs += 1;
    const summaryPath = join(root, `summary-${runs}`);
    const outputPath = join(root, `output-${runs}`);
    writeFileSync(summaryPath, '');
    writeFileSync(outputPath, '');
    return new Promise<{
      code: number;
      stdout: string;
      stderr: string;
      summary: string;
      output: string;
      published: string | undefined;
    }>((resolve, reject) => {
      execFile(
        process.execPath,
        ['--import', tsx, script(name), ...args],
        {
          cwd,
          env: {
            ...process.env,
            TSX_TSCONFIG_PATH: tsconfig,
            PATH: `${bin}${delimiter}${process.env.PATH}`,
            TMPDIR: temp,
            TSX_DISABLE_CACHE: '1',
            GITHUB_STEP_SUMMARY: summaryPath,
            GITHUB_OUTPUT: outputPath,
            ...env,
          },
        },
        (error, stdout, stderr) => {
          const code = error?.code ?? 0;
          if (typeof code !== 'number') {
            reject(error);
            return;
          }
          const output = readFileSync(outputPath, 'utf8');
          resolve({
            code,
            stdout,
            stderr,
            summary: readFileSync(summaryPath, 'utf8'),
            output,
            published: output.match(/^report-directory=(.+)$/m)?.[1],
          });
        },
      );
    });
  };
  return { root, cwd, temp, put, run };
}

function download(published: string | undefined, parts: string): void {
  mkdirSync(parts, { recursive: true });
  if (!published) return;
  for (const name of readdirSync(published)) copyFileSync(join(published, name), join(parts, name));
}

async function selectionOf(contents: Record<string, string>, limit?: number): Promise<string> {
  const sources: Record<string, unknown> = {};
  const parts: PlannedPart[] = [];
  for (const [file, content] of Object.entries(contents)) {
    const split = await splitSource(file, content, limit);
    sources[file] = split.source;
    parts.push(...split.parts);
  }
  return JSON.stringify({ files: Object.keys(contents), skipped: [], sources, parts });
}

function commitChange(cwd: string, put: (path: string, content: string) => void) {
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=F', '-c', 'user.email=f@x.test', ...args],
      { cwd, encoding: 'utf8' },
    ).trim();
  return (contents: Record<string, string>): string => {
    git('init', '-q');
    for (const file of Object.keys(contents)) put(file, 'export type Value = number;\n');
    git('add', 'lib');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    for (const [file, content] of Object.entries(contents)) put(file, content);
    git('add', 'lib');
    git('commit', '-qm', 'change');
    return base;
  };
}

interface ReportedMutant {
  mutatorName: string;
  replacement: string;
  location: Record<'start' | 'end', { line: number; column: number }>;
  status: string;
}

function outcomesOfReport(published: string | undefined) {
  const report = JSON.parse(
    readFileSync(join(published ?? '', 'mutation-report.json'), 'utf8'),
  ) as {
    files: Record<string, { mutants: ReportedMutant[] }>;
  };
  return Object.entries(report.files).flatMap(([file, { mutants }]) =>
    mutants
      .map(({ mutatorName, replacement, location: { start, end }, status }) =>
        [
          file,
          mutatorName,
          replacement,
          start.line,
          start.column,
          end.line,
          end.column,
          status,
        ].join(' '),
      )
      .sort(),
  );
}

afterEach(() => {
  for (const directory of dirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('the lines of one part', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it(
    'gives the mutants, statuses and verdict of one run when real Stryker mutates the lines apart',
    async () => {
      const { root, cwd, put, run } = workspace();
      symlinkSync(modules, join(cwd, 'node_modules'), 'dir');
      put('package.json', '{"type":"module"}');
      put(
        'vitest.config.mjs',
        'export default { test: { include: ["tests/*.test.js"], maxWorkers: 1 } };',
      );
      put(
        'tests/calculator.test.js',
        `import { expect, it } from 'vitest';
import { add, twice } from '../lib/calculator.ts';
it('adds', () => expect(add(3, 4)).toBe(7));
it('keeps zero', () => expect(twice(0)).toBe(0));`,
      );
      const file = 'lib/calculator.ts';
      const base = commitChange(cwd, put)({ [file]: calculator });
      const singleRun = run('check-mutation-changed.ts', ['--base', base]);
      const selection = await selectionOf({ [file]: calculator }, 1);
      const planned: PlannedPart[] = JSON.parse(selection).parts;
      const [single, ...measuredParts] = await Promise.all([
        singleRun,
        ...planned.map((part, index) =>
          run('mutation-changed-part.ts', [], {
            CHANGED_PART: String(index),
            CHANGED_FILE: file,
            CHANGED_LINES: `${part.start}-${part.end}`,
          }),
        ),
      ]);
      const parts = join(root, 'parts');
      for (const measured of measuredParts) {
        expect(measured.code, measured.stderr).toBe(0);
        download(measured.published, parts);
      }
      const split = await run('mutation-changed-verdict.ts', ['--parts', parts], {
        PLAN_RESULT: 'success',
        PART_RESULT: 'success',
        SELECTION: selection,
      });

      expect(planned.map(({ start, end, mutants }) => [start, end, mutants])).toEqual([
        [1, 4, 2],
        [5, 7, 2],
      ]);
      expect(single.code, single.stderr).toBe(0);
      expect(split.code, split.stderr).toBe(0);
      expect(split.summary).toContain(`| ${file} | 75.0% | 3/4 |`);
      expect(split.summary).toBe(single.summary);
      expect(outcomesOfReport(split.published)).toEqual(outcomesOfReport(single.published));
    },
    SUBPROCESS_TEST_TIMEOUT_MS * 2,
  );
});
