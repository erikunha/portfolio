#!/usr/bin/env tsx
import { execFileSync, spawnSync } from 'node:child_process';
import {
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isMain } from '../lib/is-main';
import { GATES, type Gate } from './manifest';

const PACKAGE_FILE = 'package.json';
const MANIFEST_FILE = 'scripts/gates/manifest.ts';
const MODULES_DIR = 'node_modules';
const REDIS_CONFIG = 'vitest.redis.config.ts';
const REDIS_URL_ENV = 'REDIS_TEST_URL';
const DOES_NOTHING = 'true';
const PARTS_AROUND_ONE_MATCH = 2;
const JSON_INDENT = 2;
const SEGMENT_SEPARATOR = ' && ';
const PACKAGE_SCRIPT = /^pnpm ([\w:-]+)$/;
const BROWSER_SPEC = /\.spec\.ts$/;
const REDIS_TEST = /\.redis\.test\.ts$/;
const GIT_ENV = /^GIT_/;
const BYTES_PER_KIB = 1024;
const LIST_LIMIT_MIB = 64;
const LIST_LIMIT = LIST_LIMIT_MIB * BYTES_PER_KIB * BYTES_PER_KIB;
const ASSERTION_ERROR = 'AssertionError';
const TAIL_LINES = 8;
const EXIT = { OK: 0, STAYED_GREEN: 1, NOT_MEASURED: 2 } as const;

export interface Blinding {
  gate: string;
  label: string;
  fixture: string;
  file: string;
  content: string;
}

export interface LeftRow {
  gate: string;
  reason: string;
}

export type Run = { outcome: 'passed' | 'assertion failed' } | { outcome: 'unknown'; tail: string };

export interface Result {
  gate: string;
  label: string;
  fixture: string;
  verdict: 'caught' | 'stayed green' | 'not measured';
  tail?: string;
}

export interface Tree {
  packageText: string;
  manifestText: string;
  redis: boolean;
}

function leftReason(gate: Gate, redis: boolean): string | undefined {
  if (!('fixture' in gate)) return gate.fixtureGap;
  if (BROWSER_SPEC.test(gate.fixture))
    return 'its fixture is a browser spec that the command itself runs';
  if (REDIS_TEST.test(gate.fixture) && !redis) return `its fixture needs ${REDIS_URL_ENV}`;
  return undefined;
}

function blindingsOf(gate: Gate, fixture: string, tree: Tree): Blinding[] {
  const manifest = JSON.parse(tree.packageText) as { scripts: Record<string, string> };
  const name = PACKAGE_SCRIPT.exec(gate.command)?.[1] ?? '';
  const line = manifest.scripts[name];
  if (line === undefined) {
    const quoted = `'${gate.command}'`;
    if (tree.manifestText.split(quoted).length !== PARTS_AROUND_ONE_MATCH) {
      throw new Error(`${gate.id}: ${MANIFEST_FILE} does not hold ${quoted} exactly once`);
    }
    const content = tree.manifestText.replace(quoted, () => `'${DOES_NOTHING}'`);
    return [{ gate: gate.id, label: gate.command, fixture, file: MANIFEST_FILE, content }];
  }
  const segments = line.split(SEGMENT_SEPARATOR);
  return segments.map((segment, blinded) => {
    const rest = segments.map((other, index) => (index === blinded ? DOES_NOTHING : other));
    const scripts = { ...manifest.scripts, [name]: rest.join(SEGMENT_SEPARATOR) };
    return {
      gate: gate.id,
      label: `${PACKAGE_FILE} ${name}: ${segment}`,
      fixture,
      file: PACKAGE_FILE,
      content: `${JSON.stringify({ ...manifest, scripts }, null, JSON_INDENT)}\n`,
    };
  });
}

export function plan(gates: readonly Gate[], tree: Tree) {
  const left: LeftRow[] = [];
  const blindings = gates.flatMap((gate) => {
    const reason = leftReason(gate, tree.redis);
    if (reason !== undefined) left.push({ gate: gate.id, reason });
    return reason === undefined && 'fixture' in gate ? blindingsOf(gate, gate.fixture, tree) : [];
  });
  return { blindings, left };
}

function verdictOf(run: Run): Pick<Result, 'verdict' | 'tail'> {
  if (run.outcome === 'unknown') return { verdict: 'not measured', tail: run.tail };
  return { verdict: run.outcome === 'passed' ? 'stayed green' : 'caught' };
}

export function sweep(
  root: string,
  blindings: readonly Blinding[],
  run: (fixture: string) => Run,
): Result[] {
  const fixtures = [...new Set(blindings.map((blinding) => blinding.fixture))];
  const before = new Map(fixtures.map((fixture) => [fixture, run(fixture)]));
  return blindings.map(({ gate, label, fixture, file, content }) => {
    const row = { gate, label, fixture };
    const unblinded = before.get(fixture);
    if (unblinded?.outcome !== 'passed') {
      const said = unblinded?.outcome === 'unknown' ? `\n${unblinded.tail}` : '';
      const tail = `the fixture does not pass before any blinding${said}`;
      return { ...row, verdict: 'not measured', tail };
    }
    const path = join(root, file);
    const original = readFileSync(path, 'utf8');
    try {
      writeFileSync(path, content);
      return { ...row, ...verdictOf(run(fixture)) };
    } finally {
      writeFileSync(path, original);
    }
  });
}

function exitCode(results: readonly Result[]): number {
  if (results.some((result) => result.verdict === 'stayed green')) return EXIT.STAYED_GREEN;
  const unmeasured = results.some((result) => result.verdict === 'not measured');
  return unmeasured ? EXIT.NOT_MEASURED : EXIT.OK;
}

export function report(results: readonly Result[], left: readonly LeftRow[]) {
  const count = (verdict: Result['verdict']) =>
    results.filter((result) => result.verdict === verdict).length;
  const missed = results.filter((result) => result.verdict !== 'caught');
  const rows = new Set(results.map((result) => result.gate)).size;
  return {
    code: exitCode(results),
    lines: [
      ...missed.flatMap((miss) => [
        `${miss.verdict}: ${miss.gate}, ${miss.label} (${miss.fixture})`,
        ...(miss.tail?.split('\n').map((line) => `  ${line}`) ?? []),
      ]),
      ...left.map((row) => `left: ${row.gate}, ${row.reason}`),
      `${rows} rows blinded in ${results.length} blindings, ${count('caught')} caught, ${count('stayed green')} stayed green, ${count('not measured')} not measured, ${left.length} rows left`,
    ],
  };
}

function withoutGitIdentity(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !GIT_ENV.test(name)),
  ) as NodeJS.ProcessEnv;
}

export function scratchCopy(root: string, to: string): void {
  const env = withoutGitIdentity();
  const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: LIST_LIMIT,
  });
  const files = listed.split('\0').filter((file) => file !== '' && existsSync(join(root, file)));
  for (const file of files) {
    mkdirSync(dirname(join(to, file)), { recursive: true });
    cpSync(join(root, file), join(to, file), { verbatimSymlinks: true });
  }
  cpSync(join(root, MODULES_DIR), join(to, MODULES_DIR), {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, { cwd: to, env, input, stdio: ['pipe', 'ignore', 'pipe'] });
  git(['init', '-q']);
  git(['add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'], files.join('\0'));
  git([
    '-c',
    'user.name=sweep',
    '-c',
    'user.email=sweep@localhost',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '--no-verify',
    '-m',
    'chore(repo): copy',
  ]);
}

interface Assertion {
  status: string;
  failureMessages: string[];
}

interface TestReport {
  testResults: { message: string; assertionResults: Assertion[] }[];
}

function readRun(status: number | null, written: TestReport | undefined, stderr: string): Run {
  const suites = written?.testResults ?? [];
  const assertions = suites.flatMap((suite) => suite.assertionResults);
  const failures = assertions
    .filter((assertion) => assertion.status === 'failed')
    .flatMap((assertion) => assertion.failureMessages);
  if (status !== null && failures.some((message) => message.startsWith(ASSERTION_ERROR))) {
    return { outcome: 'assertion failed' };
  }
  if (status === 0 && assertions.some((assertion) => assertion.status === 'passed')) {
    return { outcome: 'passed' };
  }
  const reported = [...suites.map((suite) => suite.message), ...failures]
    .map((message) => message.split('\n')[0])
    .filter(Boolean)
    .join('\n');
  const said = [stderr.trim(), reported].filter(Boolean).join('\n');
  return { outcome: 'unknown', tail: said.split('\n').slice(-TAIL_LINES).join('\n') };
}

export function vitestRun(root: string, fixture: string): Run {
  const config = REDIS_TEST.test(fixture) ? ['--config', REDIS_CONFIG] : [];
  const vitest = join(root, MODULES_DIR, 'vitest', 'vitest.mjs');
  const folder = mkdtempSync(join(tmpdir(), 'blind-run-'));
  const file = join(folder, 'report.json');
  const args = [vitest, 'run', ...config, fixture, '--reporter=json', `--outputFile=${file}`];
  try {
    const { status, stderr } = spawnSync(process.execPath, args, {
      cwd: root,
      env: withoutGitIdentity(),
      encoding: 'utf8',
      maxBuffer: LIST_LIMIT,
    });
    const written = existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as TestReport)
      : undefined;
    return readRun(status, written, stderr);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function main(root: string): number {
  const copy = mkdtempSync(join(tmpdir(), 'blind-fixtures-'));
  try {
    scratchCopy(root, copy);
    const { blindings, left } = plan(GATES, {
      packageText: readFileSync(join(copy, PACKAGE_FILE), 'utf8'),
      manifestText: readFileSync(join(copy, MANIFEST_FILE), 'utf8'),
      redis: Boolean(process.env[REDIS_URL_ENV]),
    });
    const results = sweep(copy, blindings, (fixture) => {
      process.stdout.write('.');
      return vitestRun(copy, fixture);
    });
    const { code, lines } = report(results, left);
    process.stdout.write(`\n${lines.join('\n')}\n`);
    return code;
  } catch (error) {
    process.stderr.write(`gates:blind could not sweep: ${String(error)}\n`);
    return EXIT.NOT_MEASURED;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) process.exit(main(process.cwd()));
