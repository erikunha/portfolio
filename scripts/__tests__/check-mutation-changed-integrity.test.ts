import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { nativeMutationReportWriter } from './fixtures/native-mutation-report.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const gate = fileURLToPath(new URL('../gates/check-mutation-changed.ts', import.meta.url));
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const tsx = import.meta.resolve('tsx');
const strong = 'lib/strong.ts';
const weak = 'lib/weak.ts';
const types = 'lib/types.d.ts';
const source = [
  '// arithmetic fixture',
  '',
  '',
  '',
  '',
  'export function sum(a: number, b: number) {',
  '  return a + b;',
  '}',
].join('\n');
const location = { start: { line: 7, column: 10 }, end: { line: 7, column: 15 } };
const killed = {
  id: '0',
  status: 'Killed',
  coveredBy: ['0'],
  testsCompleted: 1,
  mutatorName: 'ArithmeticOperator',
  location,
};
const survived = {
  id: '1',
  status: 'Survived',
  coveredBy: ['0'],
  testsCompleted: 1,
  replacement: '-',
  mutatorName: 'ArithmeticOperator',
  location,
};
const dirs: string[] = [];

interface ChildResult {
  code: number;
  stdout: string;
  stderr: string;
  summary: string;
  directory: string | undefined;
}

interface RunnerFixture {
  files: string[];
  plan: [string, string][];
  report: unknown;
  exit?: number;
  overlap?: 'first' | 'second';
  signal?: NodeJS.Signals;
  childWritesStepFiles?: boolean;
}

const runner = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
${nativeMutationReportWriter}
const fixture = JSON.parse(process.env.MUTATION_FIXTURE);
const directory = process.env.STRYKER_CHANGED_RUN_DIR || process.cwd();
async function writeResults() {
  if (fixture.childWritesStepFiles) {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Child test summary\\n');
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'report-directory=child-test\\n');
  }
  writeFileSync(join(directory, 'mutation-plan.json'), JSON.stringify({
    files: fixture.files,
    mutants: fixture.plan.map(([file, id]) => ({ file, id })),
  }));
  const report = { schemaVersion: '1.0', thresholds: { high: 80, low: 60 }, ...fixture.report };
  for (const [file, result] of Object.entries(report.files ?? {})) {
    report.files[file] = {
      language: 'typescript',
      source: existsSync(file) ? readFileSync(file, 'utf8') : ${JSON.stringify(source)},
      ...result,
    };
  }
  await writeNativeMutationReports(directory, report);
  if (fixture.signal) process.kill(process.pid, fixture.signal);
  else process.exit(fixture.exit ?? 0);
}
if (fixture.overlap) {
  writeFileSync(join(process.cwd(), fixture.overlap), '');
  const other = fixture.overlap === 'first' ? 'second' : 'first';
  const start = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - start > 4000) process.exit(99);
    if (existsSync(join(process.cwd(), other))) {
      clearInterval(timer);
      setTimeout(writeResults, fixture.overlap === 'first' ? 100 : 0);
    }
  }, 10);
} else {
  writeResults();
}
`;

function fixture(changed: string[], removed: string[] = []) {
  const cwd = mkdtempSync(join(tmpdir(), 'mutation-changed-test-'));
  dirs.push(cwd);
  const bin = join(cwd, 'bin');
  const output = join(cwd, 'tmp');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      stdio: 'pipe',
      encoding: 'utf8',
    }).trim();
  const put = (path: string, content: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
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
  for (const path of [...changed, ...removed]) put(path, 'export type Value = number;\n');
  put('lib/deleted-test.ts', source);
  git('add', 'lib');
  commit();
  const base = git('rev-parse', 'HEAD');
  for (const path of changed) {
    put(path, path.endsWith('.d.ts') ? 'export type Value = string;\n' : source);
  }
  for (const path of removed) rmSync(join(cwd, path));
  git('add', '-u');
  commit();
  mkdirSync(bin);
  mkdirSync(output);
  writeFileSync(join(bin, 'pnpm'), runner, { mode: 0o755 });
  return (data: RunnerFixture) => {
    const suffix = data.overlap ?? 'only';
    const summaryPath = join(cwd, `summary-${suffix}`);
    const outputPath = join(cwd, `output-${suffix}`);
    return new Promise<ChildResult>((resolve, reject) => {
      execFile(
        process.execPath,
        ['--import', tsx, gate, '--base', base],
        {
          cwd,
          env: {
            ...process.env,
            TSX_TSCONFIG_PATH: tsconfig,
            PATH: `${bin}${delimiter}${process.env.PATH}`,
            TMPDIR: output,
            GITHUB_STEP_SUMMARY: summaryPath,
            GITHUB_OUTPUT: outputPath,
            MUTATION_FIXTURE: JSON.stringify(data),
          },
        },
        (error, stdout, stderr) => {
          const code = error?.code ?? 0;
          if (typeof code !== 'number') {
            reject(error);
            return;
          }
          const read = (file: string) => {
            try {
              return readFileSync(file, 'utf8');
            } catch {
              return '';
            }
          };
          resolve({
            code,
            stdout,
            stderr,
            summary: read(summaryPath),
            directory: read(outputPath).match(/^report-directory=(.+)$/m)?.[1],
          });
        },
      );
    });
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('changed-file mutation report integrity', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('returns an infrastructure failure when execution stops with partial results', async () => {
    const run = fixture([strong, weak]);
    const outcomes = await Promise.all([
      run({
        files: [strong, weak],
        plan: [
          [strong, '0'],
          [weak, '1'],
        ],
        report: { files: { [strong]: { mutants: [killed] } } },
        exit: 137,
        overlap: 'first',
      }),
      run({
        files: [strong, weak],
        plan: [
          [strong, '0'],
          [weak, '1'],
        ],
        report: { files: { [strong]: { mutants: [killed] } } },
        signal: 'SIGTERM',
        overlap: 'second',
      }),
    ]);
    for (const result of outcomes) {
      expect(result.code, result.stderr).toBe(2);
      expect(result.stderr).toContain('INFRA');
      expect(result.summary).not.toContain('| File | Score');
    }
  });

  it('refuses incomplete results even when the available file scored 100 percent', async () => {
    const run = fixture([strong, weak]);
    for (const files of [
      { [strong]: { mutants: [killed] } },
      {
        [strong]: { mutants: [killed] },
        [weak]: { mutants: [{ ...killed, id: '1', status: 'Pending' }] },
      },
    ]) {
      const result = await run({
        files: [strong, weak],
        plan: [
          [strong, '0'],
          [weak, '1'],
        ],
        report: { files },
      });
      expect(result.code, result.stderr).toBe(2);
      expect(result.stderr).toContain('INFRA');
    }
  });

  it('refuses malformed and unexpected result identities', { timeout: 20_000 }, async () => {
    const run = fixture([strong]);
    for (const report of [
      {},
      { files: { [strong]: {} } },
      { files: { [strong]: { mutants: [killed, killed] } } },
      { files: { [strong]: { mutants: [{ ...killed, id: '1' }] } } },
      { files: { [weak]: { mutants: [killed] } } },
      { files: { [strong]: { mutants: [{ ...killed, status: 'Unknown' }] } } },
    ]) {
      const result = await run({ files: [strong], plan: [[strong, '0']], report });
      expect(result.code, result.stderr).toBe(2);
      expect(result.stderr).toContain('INFRA');
    }
  });

  it('refuses a selected file absent from the instrumented input set', async () => {
    const bracketed = 'lib/[segment]/entry.ts';
    const run = fixture([bracketed]);
    const result = await run({ files: ['lib/s/entry.ts'], plan: [], report: { files: {} } });
    expect(result.code, result.stderr).toBe(2);
    expect(result.stderr).toContain(bracketed);
  });

  it('accepts a selected declaration file after a completed zero-mutant run', async () => {
    const run = fixture([types]);
    const result = await run({ files: [types], plan: [], report: { files: {} } });
    expect(result.code, result.stderr).toBe(0);
    expect(result.summary).toContain('no scoreable mutants');
    expect(result.directory).toBeDefined();
  });

  it('reports an infrastructure failure for a source with only runtime errors', async () => {
    const run = fixture([strong, weak]);
    const result = await run({
      files: [strong, weak],
      plan: [
        [strong, '0'],
        [weak, '1'],
      ],
      report: {
        files: {
          [strong]: { mutants: [killed] },
          [weak]: { mutants: [{ ...killed, id: '1', status: 'RuntimeError' }] },
        },
      },
    });
    expect(result.code, result.stderr).toBe(2);
    expect(result.stderr).toContain(weak);
  });

  it('fails a weak file alongside a strong file', async () => {
    const files = [strong, weak, ...Array.from({ length: 4 }, (_, i) => `lib/extra${i}.ts`)];
    const plan: [string, string][] = files.map((file, i) => [file, String(i)]);
    const survivorId = '10';
    plan.push([weak, survivorId]);
    const report = {
      files: Object.fromEntries(
        files.map((file, i) => [
          file,
          {
            mutants: [
              { ...killed, id: String(i) },
              ...(file === weak ? [{ ...survived, id: survivorId }] : []),
            ],
          },
        ]),
      ),
    };
    const result = await fixture(files)({ files, plan, report });
    expect(result.code, result.stderr).toBe(1);
    expect(result.summary).toContain(`| ${weak} | 50.0% | 1/2 |`);
    expect(result.stderr).toContain(`${weak}:7 Survived ArithmeticOperator`);
    expect(result.directory).toBeDefined();
  });

  it('accepts exit one only when the completed aggregate explains it', async () => {
    const run = fixture([strong]);
    const report = { files: { [strong]: { mutants: [killed] } } };
    const fixtureData: RunnerFixture = { files: [strong], plan: [[strong, '0']], report, exit: 1 };
    const unexplained = await run(fixtureData);
    expect(unexplained.code, unexplained.stderr).toBe(2);
    const low = await run({
      ...fixtureData,
      plan: [
        [strong, '0'],
        [strong, '1'],
      ],
      report: { files: { [strong]: { mutants: [killed, survived] } } },
    });
    expect(low.code, low.stderr).toBe(1);
    expect(low.summary).toContain(`| ${strong} | 50.0% | 1/2 |`);
    expect(low.directory).toBeDefined();
  });

  it('selects a surviving source when its colocated test is deleted', async () => {
    const file = 'lib/deleted-test.ts';
    // behavioral-test-allow: the paths name sources of a seeded temporary project
    const run = fixture([], ['lib/deleted-test.test.ts']);
    const result = await run({
      files: [file],
      plan: [[file, '0']],
      report: { files: { [file]: { mutants: [killed] } } },
    });
    expect(result.code, result.stderr).toBe(0);
    expect(result.summary).toContain(`| ${file} | 100.0% | 1/1 |`);
  });

  it('keeps simultaneous mutation runs independent', async () => {
    const run = fixture([strong]);
    const [passing, failing] = await Promise.all([
      run({
        files: [strong],
        plan: [[strong, '0']],
        report: { files: { [strong]: { mutants: [killed] } } },
        overlap: 'first',
        childWritesStepFiles: true,
      }),
      run({
        files: [strong],
        plan: [
          [strong, '0'],
          [strong, '1'],
        ],
        report: { files: { [strong]: { mutants: [killed, survived] } } },
        exit: 1,
        overlap: 'second',
      }),
    ]);
    expect(passing.code, passing.stderr).toBe(0);
    expect(failing.code, failing.stderr).toBe(1);
    expect(passing.summary).not.toContain('Child test summary');
    expect(passing.directory).toBeDefined();
    expect(failing.directory).toBeDefined();
    expect(passing.directory).not.toBe(failing.directory);
    expect(
      readFileSync(join(passing.directory as string, 'mutation-report.json'), 'utf8'),
    ).not.toContain('Survived');
    expect(
      readFileSync(join(failing.directory as string, 'mutation-report.json'), 'utf8'),
    ).toContain('Survived');
  });
});
