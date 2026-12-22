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
import { nativeMutationReportWriter } from './fixtures/native-mutation-report.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const script = (name: string) => fileURLToPath(new URL(`../gates/${name}`, import.meta.url));
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const tsx = import.meta.resolve('tsx');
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
const source = 'export const sum = (a: number, b: number) => a + b;';
const strong = 'lib/strong.ts';
const weak = 'lib/weak.ts';
const dirs: string[] = [];

const runner = `#!${process.execPath}
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
${nativeMutationReportWriter}
const outcomes = JSON.parse(process.env.MUTATION_OUTCOMES);
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
const files = JSON.parse(process.env.STRYKER_CHANGED_FILES);
const mutants = files.flatMap((file, at) =>
  outcomes[file].map((status, index) => ({ file, id: at + '-' + index, status })),
);
writeFileSync(join(directory, 'mutation-plan.json'), JSON.stringify({
  files,
  mutants: mutants.map(({ file, id }) => ({ file, id })),
}));
const report = { schemaVersion: '1.0', thresholds: { high: 80, low: 65 }, files: {} };
for (const file of files) {
  report.files[file] = {
    language: 'typescript',
    source: readFileSync(file, 'utf8'),
    mutants: mutants.filter((mutant) => mutant.file === file).map(({ id, status }) => ({
      id,
      status,
      coveredBy: ['0'],
      testsCompleted: 1,
      mutatorName: 'ArithmeticOperator',
      location: { start: { line: 1, column: 1 }, end: { line: 1, column: 6 } },
    })),
  };
}
writeNativeMutationReports(directory, report).then(() => {
  if (process.env.MUTATION_KILL_SIGNAL) process.kill(process.pid, process.env.MUTATION_KILL_SIGNAL);
});
`;

function workspace(script_ = runner) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'mutation-part-test-'));
  dirs.push(root);
  const cwd = join(root, 'repo');
  const bin = join(root, 'bin');
  const temp = join(root, 'tmp');
  for (const directory of [cwd, bin, temp]) mkdirSync(directory);
  writeFileSync(join(bin, 'pnpm'), script_, { mode: 0o755 });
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

function partEnv(part: number, file: string, outcomes: Record<string, string[]>) {
  return {
    CHANGED_PART: String(part),
    CHANGED_FILE: file,
    MUTATION_OUTCOMES: JSON.stringify(outcomes),
  };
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

describe('one part of the changed files', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('delivers only its receipt and two reports, and leaves the threshold to the verdict', async () => {
    const { put, run } = workspace();
    put(weak, source);

    const part = await run(
      'mutation-changed-part.ts',
      [],
      partEnv(1, weak, { [weak]: ['Killed', 'Survived'] }),
    );

    expect(part.code, part.stderr).toBe(0);
    expect(readdirSync(part.published ?? '').sort()).toEqual([
      'part-1.json',
      'part-1.mutation-report.html',
      'part-1.mutation-report.json',
    ]);
  });

  it('delivers nothing when Stryker is stopped before it finishes', async () => {
    const { put, run, temp } = workspace();
    put(weak, source);

    const part = await run('mutation-changed-part.ts', [], {
      ...partEnv(0, weak, { [weak]: ['Killed'] }),
      MUTATION_KILL_SIGNAL: 'SIGTERM',
    });

    expect(part.code).toBe(2);
    expect(part.stderr).toContain('SIGTERM');
    expect(part.output).toBe('');
    expect(readdirSync(temp)).toEqual([]);
  });

  it.each([
    ['', weak],
    ['-1', weak],
    ['0', ''],
  ])('refuses to run with part "%s" and file "%s"', async (part, file) => {
    const { run } = workspace();

    const result = await run('mutation-changed-part.ts', [], {
      CHANGED_PART: part,
      CHANGED_FILE: file,
      MUTATION_OUTCOMES: '{}',
    });

    expect(result.code).toBe(2);
    expect(result.output).toBe('');
  });
});

describe('the lines of one part', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each(['0-1', '2-1', '1-2', 'all'])(
    'refuses the range "%s" of a one-line file',
    async (lines) => {
      const { put, run } = workspace();
      put(weak, source);

      const part = await run('mutation-changed-part.ts', [], {
        ...partEnv(0, weak, { [weak]: ['Killed'] }),
        CHANGED_LINES: lines,
      });

      expect(part.code).toBe(2);
      expect(part.stderr).toContain('not a line range');
      expect(part.output).toBe('');
    },
  );

  it(
    'gives the mutants, statuses and verdict of one run when real Stryker mutates the lines apart',
    async () => {
      const { root, cwd, put, run } = workspace(realRunner);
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
      const selection = await selectionOf({ [file]: calculator }, 1);
      const planned: PlannedPart[] = JSON.parse(selection).parts;

      const single = await run('check-mutation-changed.ts', ['--base', base]);
      const parts = join(root, 'parts');
      for (const [index, part] of planned.entries()) {
        const measured = await run('mutation-changed-part.ts', [], {
          CHANGED_PART: String(index),
          CHANGED_FILE: file,
          CHANGED_LINES: `${part.start}-${part.end}`,
        });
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

describe('the split run against the run on one machine', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it.each([
    { statuses: ['Killed', 'Killed'], code: 0 },
    { statuses: ['Killed', 'Survived'], code: 1 },
  ])('gives exit $code to both', async ({ statuses, code }) => {
    const { root, cwd, put, run } = workspace();
    const outcomes = { [strong]: ['Killed', 'Killed'], [weak]: statuses };
    const files = [strong, weak];
    const base = commitChange(cwd, put)({ [strong]: source, [weak]: source });
    const env = { MUTATION_OUTCOMES: JSON.stringify(outcomes) };

    const single = await run('check-mutation-changed.ts', ['--base', base], env);
    const plan = await run('mutation-changed-plan.ts', ['--base', base]);
    const matrix: { file: string }[] = JSON.parse(
      plan.output.match(/^parts=(.+)$/m)?.[1] ?? 'null',
    );
    const selected = matrix.map(({ file }) => file);
    const parts = join(root, 'parts');
    for (const [index, file] of selected.entries()) {
      const part = await run('mutation-changed-part.ts', [], partEnv(index, file, outcomes));
      download(part.published, parts);
    }
    const split = await run('mutation-changed-verdict.ts', ['--parts', parts], {
      PLAN_RESULT: 'success',
      PART_RESULT: 'success',
      SELECTION: plan.output.match(/^selection=(.+)$/m)?.[1] ?? '',
    });

    expect(selected).toEqual(files);
    expect(single.code, single.stderr).toBe(code);
    expect(split.code, split.stderr).toBe(code);
    expect(split.summary).toBe(single.summary);
  });

  it('turns red and names the part whose run was stopped', async () => {
    const { root, put, run } = workspace();
    for (const file of [strong, weak]) put(file, source);
    const outcomes = { [strong]: ['Killed', 'Killed'], [weak]: ['Killed', 'Killed'] };
    const parts = join(root, 'parts');
    const delivered = await run('mutation-changed-part.ts', [], partEnv(0, strong, outcomes));
    const stopped = await run('mutation-changed-part.ts', [], {
      ...partEnv(1, weak, outcomes),
      MUTATION_KILL_SIGNAL: 'SIGKILL',
    });
    download(delivered.published, parts);
    download(stopped.published, parts);

    const split = await run('mutation-changed-verdict.ts', ['--parts', parts], {
      PLAN_RESULT: 'success',
      PART_RESULT: 'cancelled',
      SELECTION: await selectionOf({ [strong]: source, [weak]: source }),
    });

    expect(split.code).toBe(2);
    expect(split.stderr).toContain(`part 1 (${weak})`);
  });
});

describe('the plan of the changed files', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  function repository() {
    const space = workspace();
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'user.name=F',
          '-c',
          'user.email=f@x.test',
          ...args,
        ],
        { cwd: space.cwd, encoding: 'utf8' },
      ).trim();
    git('init', '-q');
    space.put('README.md', 'base');
    git('add', 'README.md');
    git('commit', '-qm', 'base');
    return { ...space, git, base: git('rev-parse', 'HEAD') };
  }

  it('gives an empty file list and prints why when nothing is to mutate', async () => {
    const { run, base } = repository();

    const plan = await run('mutation-changed-plan.ts', ['--base', base]);

    expect(plan.code, plan.stderr).toBe(0);
    expect(plan.stdout).toContain('nothing to mutate');
    expect(plan.output).toContain('parts=[]\n');
  });

  it('lists six files at most and names the rest', async () => {
    const { run, put, git, base } = repository();
    const files = Array.from({ length: 7 }, (_, index) => `lib/file${index}.ts`);
    for (const file of files) put(file, source);
    git('add', 'lib');
    git('commit', '-qm', 'change');

    const plan = await run('mutation-changed-plan.ts', ['--base', base]);

    expect(JSON.parse(plan.output.match(/^parts=(.+)$/m)?.[1] ?? 'null')).toEqual(
      files.slice(0, 6).map((file) => ({ file, label: file, lines: '' })),
    );
    expect(JSON.parse(plan.output.match(/^selection=(.+)$/m)?.[1] ?? 'null')).toMatchObject({
      files: files.slice(0, 6),
      skipped: files.slice(6),
    });
    expect(plan.stdout).toContain(files[6]);
  });

  it('gives a large file one job per range of lines, and says so', async () => {
    const { run, put, git, base } = repository();
    const large = Array.from(
      { length: 100 },
      (_, index) => `export const add${index} = (a: number, b: number) => a + b;`,
    ).join('\n');
    put('lib/large.ts', large);
    git('add', 'lib');
    git('commit', '-qm', 'change');

    const plan = await run('mutation-changed-plan.ts', ['--base', base]);

    expect(plan.code, plan.stderr).toBe(0);
    expect(JSON.parse(plan.output.match(/^parts=(.+)$/m)?.[1] ?? 'null')).toEqual([
      { file: 'lib/large.ts', label: 'lib/large.ts lines 1-50', lines: '1-50' },
      { file: 'lib/large.ts', label: 'lib/large.ts lines 51-100', lines: '51-100' },
    ]);
    expect(plan.stdout).toContain('one job for lib/large.ts lines 51-100: 100 mutant(s)');
  });

  it('says that one statement above the limit stays one part', async () => {
    const { run, put, git, base } = repository();
    const body = '  a = a + 1;\n'.repeat(200);
    put('lib/long.ts', `export function long(a: number) {\n${body}  return a;\n}`);
    git('add', 'lib');
    git('commit', '-qm', 'change');

    const plan = await run('mutation-changed-plan.ts', ['--base', base]);

    expect(plan.code, plan.stderr).toBe(0);
    expect(plan.stdout).toContain('lib/long.ts stays one part above the limit of 180');
  });

  it('fails when the changed files cannot be listed', async () => {
    const { run } = repository();

    const plan = await run('mutation-changed-plan.ts', ['--base', 'no-such-ref']);

    expect(plan.code).toBe(2);
    expect(plan.stderr).toContain('INFRA');
    expect(plan.output).toBe('');
  });
});
