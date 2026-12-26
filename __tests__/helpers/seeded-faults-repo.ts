import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { main, type RunOutcome } from '@/scripts/gates/seeded-faults';
import { isTestPath } from '@/scripts/lib/test-evidence';
import { treeFingerprint } from '@/scripts/lib/tree-fingerprint';

export const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
export const FILE = 'src/a.ts';
export const SOURCE = "export const first = 'x';\nexport const second = 'x';\n";

export interface Fault {
  id: string;
  kind: string;
  file: string;
  old: string;
  new: string;
  occurrence: number | null;
}

let template = '';
export let root = '';
export let repo = '';
export let out: string[] = [];
export let errors: string[] = [];

export const source = (): string => readFileSync(join(repo, FILE), 'utf8');

export function write(name: string, body: string): string {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return path;
}

export function git(...args: string[]): void {
  execFileSync('git', args, { cwd: repo });
}

export function commit(message: string): void {
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    '-c',
    'commit.gpgsign=false',
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-qm',
    message,
  );
}

export function fault(over: Partial<Fault> = {}): Fault {
  return {
    id: 'F1',
    kind: 'text',
    file: FILE,
    old: "first = 'x'",
    new: "first = ''",
    occurrence: null,
    ...over,
  };
}

export const listFile = (faults: readonly Fault[], name = 'list.json'): string =>
  write(name, JSON.stringify({ module: 'src', base: 'ignored', faults }));

export const resultPath = (): string => join(root, 'result.json');
export const readResult = (): unknown => JSON.parse(readFileSync(resultPath(), 'utf8'));
export const scopeFile = (): string => write('scope.txt', `${FILE}\n`);

export interface Problem {
  name: string;
  message: string;
}

export interface TestEntry {
  name: string;
  state: string;
  errors: Problem[];
}

interface ModuleEntry {
  file: string;
  state: string;
  errors: Problem[];
  tests: TestEntry[];
}

export interface Report {
  reason: string;
  unhandled: Problem[];
  modules: ModuleEntry[];
}

export const problem = (message: string, name = 'Error'): Problem => ({ name, message });

export const testEntry = (state: string, errors: Problem[] = []): TestEntry => ({
  name: `a > ${state}`,
  state,
  errors,
});

export const passing = testEntry('passed');
export const failing = testEntry('failed', [problem('expected x', 'AssertionError')]);

export function reportOf(
  tests: TestEntry[],
  over: Partial<Report> & { errors?: Problem[]; state?: string } = {},
): Report {
  const failed = tests.some((entry) => entry.state === 'failed');
  const { errors = [], state = failed ? 'failed' : 'passed', ...rest } = over;
  return {
    reason: failed ? 'failed' : 'passed',
    unhandled: [],
    modules: [{ file: 'src/a.test.ts', state, errors, tests }],
    ...rest,
  };
}

export const passes: RunOutcome = { status: 0, output: '', report: reportOf([passing]) };
export const fails: RunOutcome = { status: 1, output: '', report: reportOf([passing, failing]) };

export function runner(faulted: (content: string) => RunOutcome, baseline = passes) {
  return vi.fn(async (_targets: readonly string[]) => {
    const content = source();
    return content === SOURCE ? baseline : faulted(content);
  });
}

export function faults(argv: string[], run = runner(() => fails)): Promise<number> {
  return main(argv, {
    cwd: repo,
    run,
    log: (line) => out.push(line),
    err: (line) => errors.push(line),
  });
}

export const execute = (list: readonly Fault[], run?: ReturnType<typeof runner>): Promise<number> =>
  faults([listFile(list), scopeFile(), resultPath()], run);

export const outcomes = (name: string, record: Record<string, string>, scope = [FILE]): string =>
  write(
    name,
    JSON.stringify({
      run: name,
      ...(name.startsWith('before')
        ? { tree: 'earlier tree', tests: 'earlier tests' }
        : { tree: treeFingerprint(repo, []), tests: treeFingerprint(repo, [], isTestPath) }),
      scope,
      faults: Object.fromEntries(
        Object.entries(record).map(([id, verdict]) => [id, { hash: `hash-of-${id}`, verdict }]),
      ),
    }),
  );

export const recorded = (record: Record<string, string>): unknown => ({
  run: expect.any(String),
  tree: expect.any(String),
  tests: expect.any(String),
  scope: [FILE],
  faults: Object.fromEntries(
    Object.entries(record).map(([id, verdict]) => [id, { hash: expect.any(String), verdict }]),
  ),
});

export function setUpSeededRepo(): void {
  beforeAll(() => {
    template = mkdtempSync(join(tmpdir(), 'seeded-faults-template-'));
    repo = template;
    mkdirSync(join(repo, dirname(FILE)));
    writeFileSync(join(repo, FILE), SOURCE);
    git('init', '-q');
    git('add', '-A');
    commit('seed');
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'seeded-faults-'));
    repo = join(root, 'repo');
    out = [];
    errors = [];
    cpSync(template, repo, { recursive: true });
  });

  afterAll(() => {
    rmSync(template, { recursive: true, force: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });
}
