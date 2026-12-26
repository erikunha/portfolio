import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, type RunOutcome } from '@/scripts/gates/seeded-faults';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const MARKER_WAIT_MS = 30_000;
const MARKER_POLL_MS = 50;
const TSX = resolve('node_modules/.bin/tsx');
const SCRIPT = resolve('scripts/gates/seeded-faults.ts');
const FILE = 'src/a.ts';
const SOURCE = "export const first = 'x';\nexport const second = 'x';\n";

interface Fault {
  id: string;
  kind: string;
  file: string;
  old: string;
  new: string;
  occurrence: number | null;
}

let root = '';
let repo = '';
let out: string[] = [];
let errors: string[] = [];

const source = (): string => readFileSync(join(repo, FILE), 'utf8');

function write(name: string, body: string): string {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return path;
}

function git(...args: string[]): void {
  execFileSync('git', args, { cwd: repo });
}

function commit(message: string): void {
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

function fault(over: Partial<Fault> = {}): Fault {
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

const listFile = (faults: readonly Fault[], name = 'list.json'): string =>
  write(name, JSON.stringify({ module: 'src', base: 'ignored', faults }));

const resultPath = (): string => join(root, 'result.json');
const readResult = (): unknown => JSON.parse(readFileSync(resultPath(), 'utf8'));
const scopeFile = (): string => write('scope.txt', `${FILE}\n`);

const passes: RunOutcome = { status: 0, output: '' };
const fails: RunOutcome = { status: 1, output: '' };

function runner(faulted: (content: string) => RunOutcome, baseline = passes) {
  return vi.fn(async (_targets: readonly string[]) => {
    const content = source();
    return content === SOURCE ? baseline : faulted(content);
  });
}

function faults(argv: string[], run = runner(() => fails)): Promise<number> {
  return main(argv, {
    cwd: repo,
    run,
    log: (line) => out.push(line),
    err: (line) => errors.push(line),
  });
}

const execute = (list: readonly Fault[], run?: ReturnType<typeof runner>): Promise<number> =>
  faults([listFile(list), scopeFile(), resultPath()], run);

const outcomes = (name: string, record: Record<string, string>, scope = [FILE]): string =>
  write(
    name,
    JSON.stringify({
      scope,
      faults: Object.fromEntries(
        Object.entries(record).map(([id, verdict]) => [id, { hash: `hash-of-${id}`, verdict }]),
      ),
    }),
  );

const recorded = (record: Record<string, string>): unknown => ({
  scope: [FILE],
  faults: Object.fromEntries(
    Object.entries(record).map(([id, verdict]) => [id, { hash: expect.any(String), verdict }]),
  ),
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'seeded-faults-'));
  repo = join(root, 'repo');
  out = [];
  errors = [];
  write(`repo/${FILE}`, SOURCE);
  git('init', '-q');
  git('add', '-A');
  commit('seed');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('seeded faults run', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('marks a fault caught when the run fails', async () => {
    const run = runner(() => fails);
    expect(await execute([fault()], run)).toBe(0);
    expect(readResult()).toEqual(recorded({ F1: 'caught' }));
    expect(out).toEqual(['ran: 1 faults, 1 caught, 0 missed:']);
    expect(run.mock.calls.map(([targets]) => targets)).toEqual([[FILE], [FILE]]);
    expect(source()).toBe(SOURCE);
  });

  it('marks a fault missed when the run passes', async () => {
    const second = fault({ id: 'F2', old: "second = 'x'", new: "second = ''" });
    const run = runner((content) => (content.includes("first = ''") ? fails : passes));
    expect(await execute([fault(), second], run)).toBe(0);
    expect(readResult()).toEqual(recorded({ F1: 'caught', F2: 'missed' }));
    expect(out).toEqual(['ran: 2 faults, 1 caught, 1 missed: F2']);
  });

  it('restores the file after the run throws', async () => {
    const run = runner(() => {
      throw new Error('runner broke');
    });
    expect(await execute([fault()], run)).toBe(2);
    expect(source()).toBe(SOURCE);
    expect(errors).toEqual(['seeded-faults: runner broke']);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('replaces only the given occurrence', async () => {
    const seen: string[] = [];
    const run = runner((content) => {
      seen.push(content);
      return fails;
    });
    expect(await execute([fault({ old: "'x'", new: "'y'", occurrence: 1 })], run)).toBe(0);
    expect(seen).toEqual(["export const first = 'x';\nexport const second = 'y';\n"]);
    expect(source()).toBe(SOURCE);
  });

  it('refuses an ambiguous pattern', async () => {
    const run = runner(() => fails);
    expect(await execute([fault({ old: "'x'", new: "'y'" })], run)).toBe(2);
    expect(errors).toEqual([`seeded-faults: F1: pattern not found in ${FILE}`]);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing pattern', fault({ id: 'F2', old: 'third' })],
    ['an occurrence past the last one', fault({ id: 'F2', old: "'x'", occurrence: 2 })],
    ['a missing file', fault({ id: 'F2', file: 'src/gone.ts' })],
  ])('refuses %s before any run', async (_case, stale) => {
    const run = runner(() => fails);
    expect(await execute([fault(), stale], run)).toBe(2);
    expect(errors).toEqual([`seeded-faults: F2: pattern not found in ${stale.file}`]);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['unstaged', (): void => void write(`repo/${FILE}`, `${SOURCE}\n`)],
    [
      'staged',
      (): void => {
        write(`repo/${FILE}`, `${SOURCE}\n`);
        git('add', '-A');
      },
    ],
    ['untracked', (): void => git('rm', '-q', '--cached', FILE)],
  ])('refuses a file with %s changes', async (_state, dirty) => {
    dirty();
    const before = source();
    const run = runner(() => fails);
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual([`seeded-faults: dirty file ${FILE}`]);
    expect(run).not.toHaveBeenCalled();
    expect(source()).toBe(before);
  });

  it.each([
    ['src/a.ts', SOURCE, "first = 'x'", 'first = '],
    ['src/view.tsx', 'export const view = <p>hi</p>;\n', '</p>', ''],
    ['src/data.json', '{"name": "x"}\n', '"x"}', '"x",}'],
    ['src/tool.mjs', 'export const tool = () => 1;\n', '=> 1', '=> {'],
  ])('refuses a fault that does not parse in %s', async (file, body, old, broken) => {
    if (file !== FILE) {
      write(`repo/${file}`, body);
      git('add', '-A');
      commit('more');
    }
    const run = runner(() => fails);
    expect(await execute([fault({ file, old, new: broken })], run)).toBe(2);
    expect(errors).toEqual([`seeded-faults: F1: fault does not parse in ${file}`]);
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(join(repo, file), 'utf8')).toBe(body);
  });

  it('refuses a fault that leaves no test to run', async () => {
    const run = runner(() => ({
      status: 1,
      output: 'No test files found, exiting with code 1\n',
    }));
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual(['seeded-faults: F1: no test ran, run again']);
    expect(source()).toBe(SOURCE);
  });

  it('refuses a red baseline', async () => {
    const run = runner(() => fails, fails);
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual(['seeded-faults: tests fail without any fault']);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Error: Test timed out in 30000ms.', 'timeout'],
    ['Error: Hook timed out in 10000ms.', 'timeout'],
    ['Error: Worker exited unexpectedly', 'worker crash'],
  ])('reports a timeout instead of caught on %s', async (output, reason) => {
    expect(
      await execute(
        [fault()],
        runner(() => ({ status: 1, output })),
      ),
    ).toBe(2);
    expect(errors).toEqual([`seeded-faults: F1: ${reason}, run again`]);
    expect(source()).toBe(SOURCE);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('drops the result of an earlier run before it starts', async () => {
    outcomes('result.json', { F1: 'caught' });
    expect(
      await execute(
        [fault()],
        runner(() => fails, fails),
      ),
    ).toBe(2);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('drops the result of an earlier run even when the list is invalid', async () => {
    outcomes('result.json', { F1: 'caught' });
    expect(await faults([listFile([]), scopeFile(), resultPath()])).toBe(2);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('refuses a result path that holds something else', async () => {
    const run = runner(() => fails);
    expect(await faults([listFile([fault()]), scopeFile(), join(repo, FILE)], run)).toBe(2);
    expect(errors).toEqual([`seeded-faults: invalid file ${join(repo, FILE)}`]);
    expect(source()).toBe(SOURCE);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['no fault', []],
    ['a repeated id', [fault(), fault({ old: "second = 'x'", new: "second = ''" })]],
    ['an edit that changes nothing', [fault({ new: "first = 'x'" })]],
    ['an empty pattern', [fault({ old: '' })]],
  ])('refuses a list with %s', async (_case, list) => {
    const path = listFile(list);
    expect(await faults([path, scopeFile(), resultPath()])).toBe(2);
    expect(errors).toEqual([`seeded-faults: invalid file ${path}`]);
  });

  it.each([
    ['empty', '\n'],
    ['naming a missing file', 'src/gone.ts\n'],
  ])('refuses a scope %s', async (_case, body) => {
    const scope = write('scope.txt', body);
    const run = runner(() => fails);
    expect(await faults([listFile([fault()]), scope, resultPath()], run)).toBe(2);
    expect(errors).toEqual([`seeded-faults: invalid file ${scope}`]);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a missing or broken list', async () => {
    const missing = join(root, 'absent.json');
    const broken = write('broken.json', '{"faults": [');
    for (const path of [missing, broken]) {
      errors = [];
      expect(await faults([path, scopeFile(), resultPath()])).toBe(2);
      expect(errors).toEqual([`seeded-faults: invalid file ${path}`]);
    }
  });

  it.each([[[]], [['a', 'b']], [['compare', 'a']], [['a', 'b', 'c', 'd']]])(
    'exits 2 with the usage line on %j',
    async (argv) => {
      expect(await faults(argv)).toBe(2);
      expect(errors).toEqual([
        'usage: seeded-faults <list.json> <scope.txt> <result.json> | seeded-faults compare <before.json> <after.json>',
      ]);
    },
  );
});

describe('seeded faults compare', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const compare = (before: string, after: string): Promise<number> =>
    faults(['compare', before, after]);

  it('holds when every caught fault stays caught', async () => {
    const before = outcomes('before.json', { F1: 'caught', F2: 'missed' });
    const after = outcomes('after.json', { F2: 'caught', F1: 'caught' });
    expect(await compare(before, after)).toBe(0);
    expect(out).toEqual(['held: 1 caught faults still caught']);
  });

  it('reports a lost fault', async () => {
    const before = outcomes('before.json', { F1: 'caught', F2: 'caught' });
    const after = outcomes('after.json', { F1: 'caught', F2: 'missed' });
    expect(await compare(before, after)).toBe(1);
    expect(errors).toEqual(['lost: 1 fault(s) no longer caught: F2']);
    expect(out).toEqual([]);
  });

  it('refuses different fault sets', async () => {
    const small = outcomes('small.json', { F1: 'caught' });
    const large = outcomes('large.json', { F1: 'caught', F2: 'missed' });
    const other = outcomes('other.json', { F3: 'caught' });
    for (const [before, after] of [
      [small, large],
      [large, small],
      [small, other],
    ] as const) {
      errors = [];
      expect(await compare(before, after)).toBe(2);
      expect(errors).toEqual(['seeded-faults: fault sets differ']);
    }
  });

  const failsWithoutFirst = () =>
    vi.fn(async (_targets: readonly string[]) =>
      source().includes("first = 'x'") ? passes : fails,
    );

  const ran = async (name: string, list: readonly Fault[]): Promise<string> => {
    const path = join(root, name);
    expect(await faults([listFile(list), scopeFile(), path], failsWithoutFirst())).toBe(0);
    return path;
  };

  it('refuses a fault edited between the runs under the same id', async () => {
    const before = await ran('before.json', [fault()]);
    const after = await ran('after.json', [fault({ new: "first = 'y'" })]);
    errors = [];
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual(['seeded-faults: fault changed between the runs: F1']);
  });

  it('refuses a faulted file that changed between the runs', async () => {
    const before = await ran('before.json', [fault()]);
    write(`repo/${FILE}`, `${SOURCE}export const third = 3;\n`);
    git('add', '-A');
    commit('grow');
    const after = await ran('after.json', [fault()]);
    errors = [];
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual(['seeded-faults: fault changed between the runs: F1']);
  });

  it('refuses two runs that caught nothing', async () => {
    const before = outcomes('before.json', { F1: 'missed' });
    const after = outcomes('after.json', { F1: 'missed' });
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual([
      'seeded-faults: the run before caught no fault, so there is nothing to hold',
    ]);
    expect(out).toEqual([]);
  });

  it('refuses two runs over different scopes', async () => {
    const before = outcomes('before.json', { F1: 'caught' });
    const after = outcomes('after.json', { F1: 'caught' }, [FILE, 'src/b.ts']);
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual(['seeded-faults: scopes differ']);
  });

  it.each([
    ['no outcome', '{"scope": ["src/a.ts"], "faults": {}}'],
    [
      'an unknown outcome',
      '{"scope": ["src/a.ts"], "faults": {"F1": {"hash": "h", "verdict": "maybe"}}}',
    ],
    ['no hash', '{"scope": ["src/a.ts"], "faults": {"F1": "caught"}}'],
    ['broken JSON', '{"faults":'],
  ])('refuses a result with %s', async (_case, body) => {
    const good = outcomes('good.json', { F1: 'caught' });
    const bad = write('bad.json', body);
    expect(await compare(good, bad)).toBe(2);
    expect(errors).toEqual([`seeded-faults: invalid file ${bad}`]);
  });

  it('refuses a missing result', async () => {
    const missing = join(root, 'absent.json');
    expect(await compare(missing, outcomes('after.json', { F1: 'caught' }))).toBe(2);
    expect(errors).toEqual([`seeded-faults: invalid file ${missing}`]);
  });
});

describe('seeded faults command', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  function command(onFault: string) {
    const bin = join(root, 'bin');
    const calls = join(root, 'calls.log');
    const marker = join(root, 'faulted');
    write(
      'bin/pnpm',
      [
        '#!/bin/sh',
        `printf '%s\\n' "$*" >> '${calls}'`,
        `if grep -q "first = ''" ${FILE}; then : > '${marker}'; ${onFault}; fi`,
        'exit 0',
        '',
      ].join('\n'),
    );
    chmodSync(join(bin, 'pnpm'), 0o755);
    const child = spawn(TSX, [SCRIPT, listFile([fault()]), scopeFile(), resultPath()], {
      cwd: repo,
      detached: true,
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const closed = new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
      child.on('close', (code) => done({ code, stdout, stderr }));
    });
    return { child, closed, calls, marker };
  }

  it('runs the related tests and fails a run that finds none', async () => {
    const { closed, calls } = command('exit 1');
    expect(await closed).toMatchObject({ code: 0, stdout: 'ran: 1 faults, 1 caught, 0 missed:\n' });
    const call = `exec vitest related --run --testTimeout=30000 --passWithNoTests=false ${FILE}`;
    expect(readFileSync(calls, 'utf8')).toBe(`${call}\n${call}\n`);
    expect(source()).toBe(SOURCE);
  });

  it.each([
    ['kill -KILL $$', 'SIGKILL'],
    ['exit 137', 'exit 137'],
  ])('never counts a stopped test run as caught after %s', async (onFault, reason) => {
    const { closed } = command(onFault);
    const result = await closed;
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`seeded-faults: F1: test run stopped by ${reason}, run again`);
    expect(source()).toBe(SOURCE);
    expect(existsSync(resultPath())).toBe(false);
  });

  it.each([
    ['SIGINT', 'group', 2],
    ['SIGTERM', 'group', 2],
    ['SIGTERM', 'process', 2],
    ['SIGHUP', 'group', null],
  ] as const)('restores the file on %s to the %s', async (signal, target, code) => {
    const { child, closed, marker } = command('exec sleep 30');
    await vi.waitFor(() => expect(existsSync(marker)).toBe(true), {
      timeout: MARKER_WAIT_MS,
      interval: MARKER_POLL_MS,
    });
    expect(source()).not.toBe(SOURCE);
    process.kill(target === 'group' ? -Number(child.pid) : Number(child.pid), signal);
    const result = await closed;
    expect(source()).toBe(SOURCE);
    expect(result.code).toBe(code);
    expect(result.stderr).toContain(`seeded-faults: interrupted, restored ${FILE}`);
    expect(existsSync(resultPath())).toBe(false);
  });
});
