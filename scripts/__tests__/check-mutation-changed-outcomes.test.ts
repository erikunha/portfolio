import { execFile, execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { nativeMutationReportWriter } from './fixtures/native-mutation-report.ts';

const gate = fileURLToPath(new URL('../gates/check-mutation-changed.ts', import.meta.url));
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const baseConfig = fileURLToPath(new URL('../../stryker.config.mjs', import.meta.url));
const changedConfig = fileURLToPath(
  new URL('../gates/stryker-changed.config.mjs', import.meta.url),
);
const modules = fileURLToPath(new URL('../../node_modules', import.meta.url));
const strykerPackage = import.meta.resolve('@stryker-mutator/core/package.json');
const stryker = fileURLToPath(new URL('bin/stryker.js', strykerPackage));
const tsx = import.meta.resolve('tsx');
const sourcePath = 'lib/arithmetic.ts';
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const nestedChangedPayload = 'fixtures/.stryker-changed-fixture/payload.txt';
const nestedFullPayload = 'fixtures/.stryker-tmp/payload.txt';
const dirs: string[] = [];
const fixtureEntries = [
  '.git',
  'lib',
  'node_modules',
  'package.json',
  'tests',
  'vitest.config.mjs',
];

const receiptWriter = `
const fs = require('node:fs');
const { join } = require('node:path');
${nativeMutationReportWriter}
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
const sandbox = process.env.STRYKER_CHANGED_SANDBOX;
if (sandbox) fs.writeFileSync(join(sandbox, 'needs-cleanup'), 'left by the child');
const source = ${JSON.stringify(sourcePath)};
const files = [source];
const mutants = [0, 1, 2].map((id) => ({
  id: String(id), status: 'Killed', coveredBy: ['0'], testsCompleted: 1,
  mutatorName: 'ArithmeticOperator',
  location: { start: { line: 1, column: 58 }, end: { line: 1, column: 63 } },
}));
if (process.env.FIXTURE_BLIND) {
  mutants[2].status = 'Survived';
  mutants[2].testsCompleted = 0;
}
fs.writeFileSync(join(directory, 'mutation-plan.json'), JSON.stringify({
  files, mutants: mutants.map(({ id }) => ({ file: source, id })),
}));
async function writeReceipt() {
  const json = join(directory, 'mutation-report.json');
  const html = join(directory, 'mutation-report.html');
  await writeNativeMutationReports(directory, {
    schemaVersion: '1.0',
    thresholds: { high: 80, low: 60 },
    files: { [source]: { language: 'typescript', source: fs.readFileSync(source, 'utf8'), mutants } },
  });
  if (process.env.FIXTURE_REPORT === 'json-link') {
    const target = join(directory, 'elsewhere.json');
    fs.renameSync(json, target);
    fs.symlinkSync(target, json);
  }
  if (process.env.FIXTURE_REPORT === 'html-directory') {
    fs.unlinkSync(html);
    fs.mkdirSync(html);
  } else if (process.env.FIXTURE_REPORT === 'html-empty') fs.writeFileSync(html, '');
  else if (process.env.FIXTURE_REPORT === 'html-missing') fs.unlinkSync(html);
}
writeReceipt().catch((error) => { console.error(error); process.exitCode = 99; });
`;

const realRunner = `
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(4);
const child = spawnSync(process.execPath, [${JSON.stringify(stryker)}, ...args, '--concurrency', '1'], { stdio: 'inherit' });
process.exitCode = child.status ?? 99;
`;

const vitestConfig = `
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const cwd = process.cwd();
const traces = process.env.MUTATION_TEST_TRACE;
const run = process.env.MUTATION_TEST_RUN;
if (run && cwd !== root) {
  writeFileSync(join(traces, run), JSON.stringify({ root, cwd, entries: readdirSync(cwd) }));
  const other = join(traces, run === 'first' ? 'second' : 'first');
  const deadline = Date.now() + 15_000;
  while (!existsSync(other)) {
    if (Date.now() > deadline) throw new Error('The other Stryker sandbox never started');
    await setTimeout(20);
  }
}
export default { test: { include: ['tests/**/*.test.js'], maxWorkers: 1 } };
`;

const sandboxProbe = `
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const pkg = ${JSON.stringify(strykerPackage)};
const source = ${JSON.stringify(sourcePath)};
const payloads = ${JSON.stringify([nestedChangedPayload, nestedFullPayload])};
const require = createRequire(pkg);
const load = (file) => import(new URL('dist/src/' + file + '.js', pkg));
const { defaultOptions } = await load('config/options-validator');
const { FileSystem } = await load('fs/file-system');
const { ProjectReader } = await load('fs/project-reader');
const { Sandbox } = await load('sandbox/sandbox');
const { TemporaryDirectory } = await load('utils/temporary-directory');
const { noopLogger } = await import(pathToFileURL(require.resolve('@stryker-mutator/util')));
const { execaCommand } = await import(pathToFileURL(require.resolve('execa')));

const cwd = process.cwd();
const [firstMode, secondMode, reports] = process.argv.slice(1);
const fileSystem = new FileSystem();
const temps = [];
const visitedPeer = [];

async function start(mode) {
  let config = 'stryker.config.mjs';
  if (mode === 'changed') {
    config = 'scripts/gates/stryker-changed.config.mjs';
    process.env.STRYKER_CHANGED_SANDBOX = fs.mkdtempSync(join(cwd, '.stryker-changed-'));
    process.env.STRYKER_CHANGED_RUN_DIR = reports;
    process.env.STRYKER_CHANGED_FILES = JSON.stringify([source]);
  }
  const { default: overrides } = await import(pathToFileURL(join(cwd, config)));
  const options = { ...defaultOptions, ...overrides };
  const project = await new ProjectReader(fileSystem, noopLogger, options).read();
  const temp = new TemporaryDirectory(noopLogger, options);
  temps.push(temp);
  await temp.initialize();
  const sandbox = new Sandbox(options, noopLogger, temp, project, execaCommand);
  await sandbox.init();
  const { arithmetic } = await import(pathToFileURL(join(temp.path, source)));
  const bin = join(temp.path, 'node_modules', '.bin', 'tsx');
  fs.accessSync(bin, fs.constants.X_OK);
  return {
    root: execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: temp.path, encoding: 'utf8' }).trim(),
    parent: dirname(temp.path),
    entries: fs.readdirSync(temp.path),
    inputs: [...project.files.keys()].map((file) => relative(cwd, file)),
    selected: [...project.filesToMutate.keys()].map((file) => relative(cwd, file)),
    copied: payloads.filter((path) => fs.existsSync(join(temp.path, path))),
    bin: fs.realpathSync(bin),
    sum: arithmetic(3, 4),
  };
}

const readdir = fs.promises.readdir;
try {
  const first = await start(firstMode);
  fs.promises.readdir = (path, ...args) => {
    if (path === first.parent) visitedPeer.push(path);
    return readdir(path, ...args);
  };
  const second = await start(secondMode);
  console.log(JSON.stringify({ first, second, visitedPeer }));
} finally {
  fs.promises.readdir = readdir;
  for (const temp of temps) await temp.dispose();
  fileSystem.dispose();
}
`;

function read(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

function runNode(args: string[], cwd: string, env: Record<string, string | undefined> = {}) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    execFile(
      process.execPath,
      args,
      { cwd, env: { ...process.env, TSX_TSCONFIG_PATH: tsconfig, ...env } },
      (error, stdout, stderr) => {
        const code = error ? error.code : 0;
        if (typeof code !== 'number') reject(error);
        else resolve({ code, stdout, stderr });
      },
    );
  });
}

function fixture({
  runner = realRunner,
  weak = false,
  extras = [],
  projectName = 'repo',
}: {
  runner?: string;
  weak?: boolean;
  extras?: string[];
  projectName?: string;
} = {}) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'mutation-outcomes-'));
  dirs.push(directory);
  const cwd = join(directory, projectName);
  const bin = join(directory, 'bin');
  const reports = join(directory, 'reports');
  const traces = join(directory, 'traces');
  for (const path of [cwd, bin, reports, traces]) mkdirSync(path);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      encoding: 'utf8',
    }).trim();
  const put = (path: string, data: string) => {
    const fullPath = join(cwd, path);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, data);
  };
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
  put('vitest.config.mjs', vitestConfig);
  put(
    'tests/arithmetic.test.js',
    `
    import { expect, it } from 'vitest';
    import { arithmetic } from '../${sourcePath}';
    it('checks arithmetic', () => {
      const result = arithmetic(3, 4);
      ${weak ? 'expect(typeof arithmetic).toBe("function");' : 'expect(result).toBe(7);'}
    });
  `,
  );
  put(sourcePath, 'export function arithmetic(a: number, b: number) { return a - b; }');
  for (const path of extras) put(path, 'export type Operand = string;');
  git('add', '--', 'lib', 'tests', 'package.json', 'vitest.config.mjs');
  commit();
  const base = git('rev-parse', 'HEAD');
  put(sourcePath, 'export function arithmetic(a: number, b: number) { return a + b; }');
  for (const path of extras) put(path, 'export type Operand = number;');
  git('add', '-u');
  commit();
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\n${runner}`, { mode: 0o755 });
  return {
    cwd,
    reports,
    traces,
    runBase: (args: string[] = []) =>
      runNode([stryker, 'run', baseConfig, '--force', '--concurrency', '1', ...args], cwd),
    run: async (name: string, env: Record<string, string | undefined> = {}) => {
      const summary = join(directory, `summary-${name}`);
      const output = join(directory, `output-${name}`);
      const result = await runNode(['--import', tsx, gate, '--base', base], cwd, {
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        TMPDIR: reports,
        TSX_DISABLE_CACHE: '1',
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_OUTPUT: output,
        MUTATION_TEST_TRACE: traces,
        ...env,
      });
      return {
        ...result,
        summary: read(summary),
        artifact: read(output).match(/^report-directory=(.+)$/m)?.[1],
      };
    },
  };
}

function reportFiles(directory: string | undefined) {
  return Object.keys(
    JSON.parse(readFileSync(join(directory ?? '', 'mutation-report.json'), 'utf8')).files,
  );
}

afterEach(() => {
  for (const directory of dirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

it('rejects a covered survivor with no completed tests', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, async () => {
  const project = fixture({ runner: receiptWriter });
  const result = await project.run('blind', { FIXTURE_BLIND: '1' });
  expect({ code: result.code, artifact: result.artifact }, result.stderr).toEqual({
    code: 2,
    artifact: undefined,
  });
  expect(result.summary).toContain('without a single test running');
  expect(result.summary).not.toContain('| File | Score');
  expect(readdirSync(project.reports)).toEqual([]);
  expect(readdirSync(project.cwd).sort()).toEqual(fixtureEntries);
});

it('publishes a verified zero percent score', { timeout: 30_000 }, async () => {
  const project = fixture({ weak: true });
  const result = await project.run('weak');
  expect(result.code, result.stderr || result.stdout).toBe(1);
  expect(result.summary).toContain(`| ${sourcePath} | 0.0% | 0/2 |`);
  expect(result.summary).toContain('Survived ArithmeticOperator');
  expect(reportFiles(result.artifact)).toEqual([sourcePath]);
  expect(read(join(result.artifact ?? '', 'mutation-report.html'))).toContain('<!DOCTYPE html>');
});

it('requires regular populated report files before publishing', { timeout: 15_000 }, async () => {
  const project = fixture({ runner: receiptWriter });
  for (const malformed of ['html-missing', 'html-empty', 'html-directory', 'json-link']) {
    const result = await project.run(malformed, { FIXTURE_REPORT: malformed });
    expect(
      { code: result.code, artifact: result.artifact },
      `${malformed}: ${result.stderr}`,
    ).toEqual({ code: 2, artifact: undefined });
    expect(result.summary).toContain('could not be verified');
    expect(result.summary).not.toContain('| File | Score');
    expect(readdirSync(project.reports)).toEqual([]);
  }
});

it('selects the files matched by the common Stryker configuration', {
  timeout: 30_000,
}, async () => {
  const project = fixture({
    extras: [
      'lib/.example.ts',
      'lib/.internal/thing.ts',
      'lib/backslash\\.hidden.ts',
      'lib/value.TS',
      'lib/index.ts',
      'lib/extra.spec.ts',
      'lib/extra.test.ts',
    ],
  });
  const baseline = await project.runBase();
  expect(baseline.code, baseline.stderr || baseline.stdout).toBe(0);
  expect(reportFiles(project.cwd)).toEqual([sourcePath]);
  const result = await project.run('config');
  expect(result.code, result.stderr || result.stdout).toBe(0);
  expect(result.stdout).toContain(`mutating 1 file(s): ${sourcePath}`);
  expect(reportFiles(result.artifact)).toEqual([sourcePath]);
});

it('isolates overlapping Stryker sandboxes inside the repository', {
  timeout: 45_000,
}, async () => {
  const project = fixture();
  const firstRun = project.run('first', { MUTATION_TEST_RUN: 'first' });
  const deadline = Date.now() + 15_000;
  const firstTrace = join(project.traces, 'first');
  while (!existsSync(firstTrace) && Date.now() < deadline) await delay(20);
  const firstSandboxReady = existsSync(firstTrace);
  const [firstOutcome, secondOutcome] = await Promise.allSettled([
    firstRun,
    project.run('second', { MUTATION_TEST_RUN: 'second' }),
  ]);
  if (firstOutcome.status === 'rejected') throw firstOutcome.reason;
  if (secondOutcome.status === 'rejected') throw secondOutcome.reason;
  const first = firstOutcome.value;
  const second = secondOutcome.value;
  for (const result of [first, second]) {
    expect(result.code, result.stderr || result.stdout).toBe(0);
    expect(result.summary).toContain(`| ${sourcePath} | 100.0% | 2/2 |`);
    expect(reportFiles(result.artifact)).toEqual([sourcePath]);
  }
  expect(firstSandboxReady).toBe(true);
  const traces = ['first', 'second'].map(
    (name) =>
      JSON.parse(read(join(project.traces, name))) as {
        cwd: string;
        root: string;
        entries: string[];
      },
  );
  const parents = traces.map(({ cwd }) => dirname(cwd));
  expect(parents[0]).not.toBe(parents[1]);
  for (const trace of traces) {
    expect(trace.root).toBe(project.cwd);
    expect(relative(project.cwd, trace.cwd)).not.toMatch(/^\.\./);
    expect(trace.entries).toContain('lib');
    for (const parent of parents) expect(trace.entries).not.toContain(basename(parent));
  }
  expect(readdirSync(project.cwd).sort()).toEqual(fixtureEntries);
  expect(first.artifact).not.toBe(second.artifact);
});

it('isolates full and changed sandboxes in both directions', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, async () => {
  type SandboxObservation = {
    root: string;
    parent: string;
    entries: string[];
    inputs: string[];
    selected: string[];
    copied: string[];
    bin: string;
    sum: number;
  };
  for (const [firstMode, secondMode] of [
    ['full', 'changed'],
    ['changed', 'full'],
  ] as const) {
    const project = fixture({ projectName: 'repo with spaces' });
    const configs = join(project.cwd, 'scripts/gates');
    mkdirSync(configs, { recursive: true });
    copyFileSync(baseConfig, join(project.cwd, basename(baseConfig)));
    copyFileSync(changedConfig, join(configs, basename(changedConfig)));
    const fixtureModules = join(project.cwd, 'node_modules');
    unlinkSync(fixtureModules);
    mkdirSync(fixtureModules);
    for (const entry of ['.bin', '@stryker-mutator']) {
      symlinkSync(join(modules, entry), join(fixtureModules, entry), 'dir');
    }
    for (const file of [nestedChangedPayload, nestedFullPayload]) {
      const path = join(project.cwd, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, 'fixture payload');
    }
    const result = await runNode(
      ['--input-type=module', '--eval', sandboxProbe, firstMode, secondMode, project.reports],
      project.cwd,
    );
    expect(result.code, result.stderr || result.stdout).toBe(0);
    const { first, second, visitedPeer } = JSON.parse(result.stdout) as {
      first: SandboxObservation;
      second: SandboxObservation;
      visitedPeer: string[];
    };
    expect(first.parent).not.toBe(second.parent);
    for (const sandbox of [first, second]) {
      expect(sandbox.root).toBe(project.cwd);
      expect(dirname(sandbox.parent)).toBe(project.cwd);
      expect(sandbox.selected).toEqual([sourcePath]);
      expect(sandbox.sum).toBe(7);
      expect(sandbox.bin).toBe(realpathSync(join(fixtureModules, '.bin', 'tsx')));
      expect.soft(sandbox.copied).toContain(nestedChangedPayload);
      expect(existsSync(sandbox.parent)).toBe(false);
    }
    const foreignParent = basename(first.parent);
    expect.soft(visitedPeer, `${secondMode} dependency scan after ${firstMode}`).toEqual([]);
    expect
      .soft(
        second.inputs.map((file) => file.split('/')[0]),
        `${secondMode} enumerated inputs`,
      )
      .not.toContain(foreignParent);
    expect
      .soft(second.entries, `${secondMode} sandbox started after ${firstMode}`)
      .not.toContain(foreignParent);
    const changed = firstMode === 'changed' ? first : second;
    expect(changed.copied).toContain(nestedFullPayload);
  }
  const inPlace = fixture();
  const smoke = await inPlace.runBase(['--inPlace']);
  expect(smoke.code, smoke.stderr || smoke.stdout).toBe(0);
  expect(reportFiles(inPlace.cwd)).toEqual([sourcePath]);
});
