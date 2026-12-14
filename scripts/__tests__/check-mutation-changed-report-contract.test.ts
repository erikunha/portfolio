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
import { delimiter, join } from 'node:path';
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
const arithmetic = 'lib/arithmetic.ts';
const arithmeticCode = 'export function arithmetic(a: number, b: number) { return a + b; }';
const specialText = '/* < "+" ⟶ */';
const operatorColumn = arithmeticCode.indexOf('a + b') + 1;
const roots: string[] = [];

const survivor = {
  id: '0',
  status: 'Survived',
  mutatorName: 'ArithmeticOperator',
  location: {
    start: { line: 2, column: operatorColumn },
    end: { line: 2, column: operatorColumn + 5 },
  },
};

const fixtureRunner = `
const { spawnSync } = require('node:child_process');
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
${nativeMutationReportWriter}
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
const [file] = JSON.parse(process.env.STRYKER_CHANGED_FILES);
const fixture = JSON.parse(process.env.FIXTURE_CASE);
writeFileSync(process.env.FIXTURE_STARTED, 'started');
async function run() {
  if (fixture.native) {
    const child = spawnSync(process.execPath, [${JSON.stringify(stryker)}, ...process.argv.slice(4), '--concurrency', '1'], { stdio: 'inherit' });
    process.exitCode = child.status ?? 99;
    return;
  }
  const source = readFileSync(file, 'utf8');
  const mutant = fixture.mutant;
  const report = { schemaVersion: '2', thresholds: { high: 80, low: 60 }, files: { [file]: { source, language: 'typescript', mutants: [mutant] } } };
  const alternate = { ...report, files: { [file]: { ...report.files[file], source: source.replace('a + b', 'b + a') } } };
  writeFileSync(join(directory, 'mutation-plan.json'), JSON.stringify({ files: [file], mutants: [{ file, id: mutant.id }] }));
  await writeNativeMutationReports(directory, report, fixture.html === 'mismatched' ? alternate : report);
  const htmlPath = join(directory, 'mutation-report.html');
  if (fixture.html === 'truncated') writeFileSync(htmlPath, readFileSync(htmlPath, 'utf8').slice(0, -8));
  if (fixture.html === 'appended') appendFileSync(htmlPath, '\\nExtra text');
}
run().catch((error) => { console.error(error); process.exitCode = 99; });
`;

interface RunnerCase {
  html?: 'truncated' | 'mismatched' | 'appended';
  mutant?: Omit<typeof survivor, 'location' | 'mutatorName'> & {
    location?: { start?: { line: number; column: number }; end?: { line: number; column: number } };
    mutatorName?: string;
  };
  native?: boolean;
}

function repository(file = arithmetic, invalidPath?: Buffer) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'mutation-report-contract-'));
  roots.push(root);
  const cwd = join(root, 'repo');
  const reports = join(root, 'reports');
  const bin = join(root, 'bin');
  for (const directory of [cwd, reports, bin, join(cwd, 'lib'), join(cwd, 'tests')]) {
    mkdirSync(directory);
  }
  const git = (args: string[], input?: Buffer) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, input });
  const commit = () =>
    git([
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      'fixture',
    ]);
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
import { arithmetic } from ${JSON.stringify(`../${file}`)};
it('runs arithmetic', () => {
  arithmetic(3, 4);
  expect(typeof arithmetic).toBe('function');
});`,
  );
  writeFileSync(join(cwd, file), 'export type Operand = number;');
  git(['add', '--', 'lib', 'tests', 'package.json', 'vitest.config.mjs']);
  commit();
  const base = git(['rev-parse', 'HEAD']).toString('utf8').trim();
  if (invalidPath) {
    const blob = git(['hash-object', '-w', '--stdin'], Buffer.from(arithmeticCode))
      .toString()
      .trim();
    const record = Buffer.concat([Buffer.from(`100644 ${blob}\t`), invalidPath, Buffer.from('\0')]);
    git(['update-index', '-z', '--index-info'], record);
    expect(git(['diff', '--cached', '--numstat', '-z']).includes(invalidPath)).toBe(true);
  } else {
    writeFileSync(join(cwd, file), `${specialText}\n${arithmeticCode}`);
    git(['add', '-u']);
  }
  commit();
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\n${fixtureRunner}`, { mode: 0o755 });

  return (name: string, fixture: RunnerCase = { mutant: survivor }) => {
    const summary = join(root, `${name}-summary`);
    const output = join(root, `${name}-output`);
    const started = join(root, `${name}-started`);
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
        FIXTURE_STARTED: started,
      },
    });
    if (child.error) throw child.error;
    const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
    const published = read(output);
    return {
      code: child.status,
      stdout: child.stdout,
      stderr: child.stderr,
      summary: read(summary),
      output: published,
      artifact: published.match(/^report-directory=(.+)$/m)?.[1],
      started: existsSync(started),
      reports: readdirSync(reports),
    };
  };
}

function expectWithheld(result: ReturnType<ReturnType<typeof repository>>, reason: string) {
  expect.soft(result.code, `${reason}\n${result.stderr || result.stdout}`).toBe(2);
  expect.soft(result.stderr, reason).toContain('INFRA');
  for (const channel of ['stdout', 'stderr', 'summary', 'output'] as const) {
    expect
      .soft(result[channel], `${reason}, ${channel}`)
      .not.toMatch(/\d+\.\d+%|report-directory=|reports:/);
  }
  expect.soft(result.reports, reason).toEqual([]);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it('withholds results for truncated or mismatched HTML', { timeout: 30_000 }, () => {
  const run = repository();
  for (const html of ['truncated', 'mismatched', 'appended'] as const) {
    const result = run(html, { mutant: survivor, html });
    expect.soft(result.started, html).toBe(true);
    expectWithheld(result, html);
    expect.soft(result.stderr, html).toContain('mutation-report.html');
  }
});

it('withholds scores for mutants missing required report fields', { timeout: 30_000 }, () => {
  const run = repository();
  const { location, ...withoutLocation } = survivor;
  const { mutatorName: _mutatorName, ...withoutMutatorName } = survivor;
  for (const [name, mutant] of Object.entries({
    withoutMutatorName,
    withoutLocation,
    withoutEnd: { ...survivor, location: { start: location.start } },
    zeroStartColumn: {
      ...survivor,
      location: { ...location, start: { ...location.start, column: 0 } },
    },
    zeroEndLine: { ...survivor, location: { ...location, end: { ...location.end, line: 0 } } },
  })) {
    const result = run(name, { mutant });
    expect.soft(result.started, name).toBe(true);
    expectWithheld(result, name);
    expect.soft(result.stderr, name).toContain('mutation-report.json has an invalid structure');
  }
  const complete = run('optional-data-omitted');
  expect(complete.code, complete.stderr).toBe(1);
  expect(complete.stderr).toContain(`${arithmetic}:2 Survived ArithmeticOperator`);
  expect(complete.summary).toContain(`| ${arithmetic} | 0.0% | 0/1 |`);
  expect(complete.artifact).toBeDefined();
});

it('rejects undecodable Git paths and preserves valid Unicode', { timeout: 30_000 }, () => {
  const invalid = Buffer.concat([
    Buffer.from('lib/invalid-'),
    Buffer.from([0xff]),
    Buffer.from('.ts'),
  ]);
  const result = repository(arithmetic, invalid)('invalid');
  expectWithheld(result, 'invalid Git path');
  expect.soft(result.stderr).toContain('UTF-8');
  expect.soft(result.started).toBe(false);

  const file = 'lib/算術-�.ts';
  const valid = repository(file)('valid');
  expect(valid.code, valid.stderr).toBe(1);
  expect(valid.stdout).toContain(`mutating 1 file(s): ${file}`);
  expect(valid.summary).toContain(`| ${file} | 0.0% | 0/1 |`);
  expect(valid.artifact).toBeDefined();
});

it('publishes a native below-floor report pair containing less-than signs and optional data', {
  timeout: 30_000,
}, () => {
  const result = repository()('native', { native: true });
  expect(result.code, result.stderr).toBe(1);
  expect(result.summary).toContain(`| ${arithmetic} | 0.0% | 0/2 |`);
  expect(result.stderr).toContain(`${arithmetic}:2 Survived ArithmeticOperator`);
  if (!result.artifact) throw new Error('Expected a published native report pair');
  const json = JSON.parse(readFileSync(join(result.artifact, 'mutation-report.json'), 'utf8'));
  expect(json.files[arithmetic].source).toContain(specialText);
  expect(json.files[arithmetic].mutants).toEqual(
    expect.arrayContaining([expect.objectContaining({ coveredBy: ['0'], testsCompleted: 1 })]),
  );
  const html = readFileSync(join(result.artifact, 'mutation-report.html'), 'utf8');
  expect(html).toContain('<"+"');
  expect(html).toMatch(/<\/html>$/);
});
