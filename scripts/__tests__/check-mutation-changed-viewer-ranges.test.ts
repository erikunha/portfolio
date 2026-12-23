import { execFileSync, spawnSync } from 'node:child_process';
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
import { basename, delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { nativeMutationReportWriter } from './fixtures/native-mutation-report.ts';

const gate = fileURLToPath(new URL('../gates/check-mutation-changed.ts', import.meta.url));
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const modules = fileURLToPath(new URL('../../node_modules', import.meta.url));
const stryker = fileURLToPath(
  new URL('bin/stryker.js', import.meta.resolve('@stryker-mutator/core/package.json')),
);
const tsx = import.meta.resolve('tsx');
const file = 'lib/arithmetic.ts';
const source =
  'export function arithmetic(a: number, b: number) {\r\n  return (\r    a +\u2028    b\u2029  );\n} // 🧮';
const start = { line: 2, column: 11 };
const eof = { line: 6, column: 8 };
const roots: string[] = [];

interface Position {
  line: number;
  column: number;
}

type Fixture = 'missing-viewer' | { start: Position; end: Position; omit?: string };

const runner = `
const { spawnSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
${nativeMutationReportWriter}
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
const [file] = JSON.parse(process.env.STRYKER_CHANGED_FILES);
const fixture = JSON.parse(process.env.FIXTURE_CASE);

async function run() {
  const htmlPath = join(directory, 'mutation-report.html');
  if (fixture === 'missing-viewer') {
    const child = spawnSync(process.execPath, [${JSON.stringify(stryker)}, ...process.argv.slice(4), '--concurrency', '1']);
    if (child.status !== 1) throw new Error('Expected a native below-floor run');
    const html = readFileSync(htmlPath, 'utf8');
    const damaged = html.replace(/<script>[\\s\\S]*?<\\/script>/, '<script></script>');
    if (damaged.length >= html.length || !damaged.includes('app.report = ')) {
      throw new Error('Expected only the viewer to be removed');
    }
    writeFileSync(htmlPath, damaged);
  } else {
    const mutant = {
      id: '0',
      status: 'Survived',
      mutatorName: 'ArithmeticOperator',
      location: { start: fixture.start, end: fixture.end },
    };
    const result = { language: 'typescript', source: readFileSync(file, 'utf8'), mutants: [mutant] };
    const report = { schemaVersion: '2', thresholds: { high: 80, low: 60 }, files: { [file]: result } };
    delete result[fixture.omit];
    delete report[fixture.omit];
    writeFileSync(join(directory, 'mutation-plan.json'), JSON.stringify({ files: [file], mutants: [{ file, id: mutant.id }] }));
    await writeNativeMutationReports(directory, report);
  }
  writeFileSync(process.env.FIXTURE_FINISHED, 'finished');
  process.exitCode = 1;
}
run().catch(() => { process.exitCode = 99; });
`;

function repository() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'mutation-viewer-ranges-'));
  roots.push(root);
  const cwd = join(root, 'repo');
  const reports = join(root, 'reports');
  const bin = join(root, 'bin');
  for (const directory of [cwd, reports, bin, join(cwd, 'lib'), join(cwd, 'tests')]) {
    mkdirSync(directory);
  }
  const git = (args: string[]) =>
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
      { cwd, encoding: 'utf8' },
    ).trim();
  git(['init', '-q']);
  symlinkSync(modules, join(cwd, 'node_modules'), 'dir');
  writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
  writeFileSync(
    join(cwd, 'vitest.config.mjs'),
    'export default { test: { include: ["tests/*.test.js"], maxWorkers: 1 } };',
  );
  writeFileSync(
    join(cwd, 'tests/arithmetic.test.js'),
    `import { expect, it } from 'vitest';
import { arithmetic } from '../${file}';
it('runs arithmetic', () => {
  arithmetic(3, 4);
  expect(typeof arithmetic).toBe('function');
});`,
  );
  writeFileSync(join(cwd, file), 'export type Operand = number;');
  git(['add', '--', 'lib', 'tests', 'package.json', 'vitest.config.mjs']);
  git(['commit', '-qm', 'base']);
  const base = git(['rev-parse', 'HEAD']);
  writeFileSync(join(cwd, file), source);
  git(['commit', '-qam', 'arithmetic']);
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\n${runner}`, { mode: 0o755 });

  return (name: string, fixture: Fixture) => {
    const summary = join(root, `${name}-summary`);
    const output = join(root, `${name}-output`);
    const finished = join(root, `${name}-finished`);
    const child = spawnSync(process.execPath, ['--import', tsx, gate, '--base', base], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        TSX_TSCONFIG_PATH: tsconfig,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        TMPDIR: reports,
        TSX_DISABLE_CACHE: '1',
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_OUTPUT: output,
        FIXTURE_CASE: JSON.stringify(fixture),
        FIXTURE_FINISHED: finished,
      },
    });
    if (child.error) throw child.error;
    const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
    const published = read(output);
    return {
      code: child.status,
      stdout: child.stdout,
      stderr: child.stderr,
      summary: read(summary),
      published,
      artifact: published.match(/^report-directory=(.+)$/m)?.[1],
      finished: existsSync(finished),
      reports: readdirSync(reports),
    };
  };
}

function expectWithheld(result: ReturnType<ReturnType<typeof repository>>, reason: string) {
  expect.soft(result.finished, reason).toBe(true);
  expect.soft(result.code, `${reason}\n${result.stderr || result.stdout}`).toBe(2);
  expect.soft(result.stderr, reason).toContain('INFRA');
  for (const channel of ['stdout', 'stderr', 'summary', 'published'] as const) {
    expect
      .soft(result[channel], `${reason}, ${channel}`)
      .not.toMatch(/\d+\.\d+%|report-directory=|reports:|Surviving mutants:|file:\/\//);
  }
  expect.soft(result.reports, reason).toEqual([]);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it('withholds results when the native viewer is missing', { timeout: 30_000 }, () => {
  const result = repository()('missing-viewer', 'missing-viewer');
  expectWithheld(result, 'removed native viewer');
  expect.soft(result.stderr).toContain('mutation-report.html');
});

it('rejects reversed and out-of-source mutant ranges', { timeout: 30_000 }, () => {
  const run = repository();
  for (const [name, range] of Object.entries({
    reversedLines: { start: eof, end: start },
    reversedColumns: { start, end: { ...start, column: start.column - 1 } },
    startBeyondLine: { start: { ...start, column: start.column + 1 }, end: eof },
    endBeyondLine: { start, end: { ...eof, column: eof.column + 1 } },
    endAfterSource: { start, end: { line: eof.line + 1, column: 1 } },
  })) {
    const result = run(name, range);
    expectWithheld(result, name);
    expect.soft(result.stderr, name).toContain('mutant range');
    if (result.artifact) rmSync(result.artifact, { recursive: true, force: true });
  }
});

it('withholds results when required native report data is missing', { timeout: 30_000 }, () => {
  const run = repository();
  for (const omit of ['source', 'language', 'thresholds', 'schemaVersion']) {
    const result = run(omit, { start, end: eof, omit });
    expectWithheld(result, omit);
    expect.soft(result.stderr, omit).toContain('mutation-report.json has an invalid structure');
    if (result.artifact) rmSync(result.artifact, { recursive: true, force: true });
  }
});

it('publishes a valid multiline mutant ending at EOF', { timeout: 30_000 }, () => {
  const run = repository();
  for (const [name, rangeStart] of Object.entries({ multiline: start, empty: eof })) {
    const result = run(name, { start: rangeStart, end: eof });
    expect(result.finished).toBe(true);
    expect(result.code, result.stderr).toBe(1);
    expect(result.summary).toContain(`| ${file} | 0.0% | 0/1 |`);
    expect(result.stderr).toContain(`${file}:${rangeStart.line} Survived ArithmeticOperator`);
    const artifact = result.artifact;
    if (!artifact) throw new Error('Expected the two original reports');
    expect(result.reports).toEqual([basename(artifact)]);
    expect(readdirSync(artifact).sort()).toEqual(['mutation-report.html', 'mutation-report.json']);
    expect(
      JSON.parse(readFileSync(join(artifact, 'mutation-report.json'), 'utf8')).files[file],
    ).toEqual({
      language: 'typescript',
      source,
      mutants: [
        {
          id: '0',
          status: 'Survived',
          mutatorName: 'ArithmeticOperator',
          location: { start: rangeStart, end: eof },
        },
      ],
    });
    rmSync(artifact, { recursive: true, force: true });
  }
});
