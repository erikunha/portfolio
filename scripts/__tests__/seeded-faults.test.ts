import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  commit,
  errors,
  execute,
  type Fault,
  FILE,
  failing,
  fails,
  fault,
  faults,
  git,
  listFile,
  out,
  outcomes,
  type Problem,
  passes,
  passing,
  problem,
  type Report,
  readResult,
  recorded,
  repo,
  reportOf,
  resultPath,
  root,
  runner,
  SOURCE,
  SUBPROCESS_TEST_TIMEOUT_MS,
  scopeFile,
  setUpSeededRepo,
  source,
  type TestEntry,
  testEntry,
  write,
} from '@/__tests__/helpers/seeded-faults-repo';
import { judge, type RunOutcome } from '@/scripts/gates/seeded-faults';

setUpSeededRepo();

describe('seeded faults run', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('marks a fault caught when the run fails', async () => {
    const run = runner(() => fails);
    expect(await execute([fault()], run)).toBe(0);
    expect(readResult()).toEqual(recorded({ F1: 'caught' }));
    expect(out).toEqual(['ran: 1 faults, 1 caught, 0 missed:']);
    expect(run.mock.calls.map(([targets]) => targets)).toEqual([[FILE], [FILE], [FILE], [FILE]]);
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
    const faulted = "export const first = 'x';\nexport const second = 'y';\n";
    expect(seen).toEqual([faulted, faulted]);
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
    expect(errors).toEqual([
      'seeded-faults: F1: not measured, no test report (exit 1): No test files found, exiting with code 1, run again',
    ]);
    expect(source()).toBe(SOURCE);
  });

  it('refuses a red baseline', async () => {
    const run = runner(() => fails, fails);
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual(['seeded-faults: tests fail without any fault']);
    expect(run).toHaveBeenCalledTimes(1);
  });

  const exit = (status: number | null, report?: unknown): RunOutcome => ({
    status,
    output: '',
    report,
  });
  const unhandled = (message: string): Report =>
    reportOf([passing], { unhandled: [problem(message)] });

  it.each([
    ['an exit code with no report', exit(1), 'no test report (exit 1)'],
    ['a report that is not one', exit(1, { reason: 'failed' }), 'no test report (exit 1)'],
    [
      'a passing report and a budget exit',
      exit(1, reportOf([passing])),
      'exit 1 with no failed test',
    ],
    [
      'a worker that exited',
      exit(1, unhandled('Worker exited unexpectedly')),
      'unhandled error: Worker exited unexpectedly',
    ],
    [
      'a worker that did not start',
      exit(1, unhandled('[vitest-pool]: Failed to start forks worker for test files a.')),
      'unhandled error: [vitest-pool]: Failed to start forks worker for test files a.',
    ],
    [
      'a worker that started too late',
      exit(1, unhandled('[vitest-pool]: Timeout starting forks runner.')),
      'unhandled error: [vitest-pool]: Timeout starting forks runner.',
    ],
    [
      'a worker that emitted an error',
      exit(1, unhandled('[vitest-pool]: Worker forks emitted error.')),
      'unhandled error: [vitest-pool]: Worker forks emitted error.',
    ],
    [
      'an unhandled error beside a failed test',
      exit(1, reportOf([failing], { unhandled: [problem('loose')] })),
      'unhandled error: loose',
    ],
    [
      'a test timeout',
      exit(1, reportOf([testEntry('failed', [problem('slow', 'TestTimeoutError')])])),
      'timeout in a > failed',
    ],
    [
      'a hook timeout beside a failed test',
      exit(1, reportOf([failing, testEntry('failed', [problem('slow', 'HookTimeoutError')])])),
      'timeout in a > failed',
    ],
    [
      'an error outside a test',
      exit(1, reportOf([failing], { errors: [problem('cannot load')] })),
      'error outside a test in src/a.test.ts: cannot load',
    ],
    [
      'a file that failed with no failed test',
      exit(1, reportOf([passing], { state: 'failed', reason: 'failed' })),
      'src/a.test.ts failed with no failed test',
    ],
    [
      'a file that did not finish',
      exit(1, reportOf([failing], { state: 'queued' })),
      'src/a.test.ts did not finish',
    ],
    [
      'a test that did not finish',
      exit(1, reportOf([failing, testEntry('pending')])),
      'a > pending did not finish',
    ],
    [
      'a failed test with no error',
      exit(1, reportOf([testEntry('failed')])),
      'a > failed failed with no error',
    ],
    [
      'an interrupted run',
      exit(1, reportOf([failing], { reason: 'interrupted' })),
      'the run ended as interrupted',
    ],
    ['a failed test and a clean exit', exit(0, reportOf([failing])), 'exit 0 with a failed test'],
    ['only skipped tests', exit(0, reportOf([testEntry('skipped')])), 'no test ran'],
    ['no test module', exit(0, reportOf([], { modules: [] })), 'no test ran'],
  ] as const)('is not caught after %s', async (_case, outcome, why) => {
    expect(
      await execute(
        [fault()],
        runner(() => outcome),
      ),
    ).toBe(2);
    expect(errors).toEqual([`seeded-faults: F1: not measured, ${why}, run again`]);
    expect(source()).toBe(SOURCE);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('runs every fault and names each one it could not measure', async () => {
    const second = fault({ id: 'F2', old: "second = 'x'", new: "second = ''" });
    const run = runner((content) => exit(1, unhandled(content.includes("first = ''") ? 'a' : 'b')));
    expect(await execute([fault(), second], run)).toBe(2);
    expect(errors).toEqual([
      'seeded-faults: F1: not measured, unhandled error: a, run again\nF2: not measured, unhandled error: b, run again',
    ]);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('refuses a baseline that was not measured', async () => {
    const run = runner(() => fails, exit(1, unhandled('loose')));
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual([
      'seeded-faults: baseline: not measured, unhandled error: loose, run again',
    ]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps no result when the tests fail after the faults are gone', async () => {
    let clean = 0;
    const run = vi.fn(async (_targets: readonly string[]) => {
      if (source() !== SOURCE) return fails;
      clean += 1;
      return clean === 1 ? passes : fails;
    });
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual(['seeded-faults: tests fail without any fault']);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('keeps no result when the tree changed during the run', async () => {
    const run = runner(() => {
      write('repo/src/a.test.ts', 'export {};\n');
      return fails;
    });
    expect(await execute([fault()], run)).toBe(2);
    expect(errors).toEqual(['seeded-faults: the tree changed during the run, run again']);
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
      errors.length = 0;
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

const inOrder = (...outcomes: readonly RunOutcome[]) => {
  let next = 0;
  return runner(() => outcomes[next++] ?? passes);
};
const failedIn = (...names: string[]): RunOutcome => ({
  status: 1,
  output: '',
  report: reportOf([passing, ...names.map((name) => ({ ...failing, name }))]),
});
const reported = (status: number, tests: TestEntry[], over: Partial<Report> = {}): RunOutcome => ({
  status,
  output: '',
  report: { ...reportOf(tests), ...over },
});
const brokenHook = reportOf([testEntry('skipped')]).modules.map((module) => ({
  ...module,
  state: 'failed',
  errors: [problem('hook broke')],
}));

describe('no verdict without a measurement', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each([
    ['the run was stopped', [{ status: null, signal: 'SIGKILL', output: '' }]],
    ['there is no report', [{ status: 1, output: 'crash' }]],
    ['a hook outside the tests failed', [reported(1, [], { modules: brokenHook })]],
    ['an error was not handled', [reported(1, [failing], { unhandled: [problem('late')] })]],
    [
      'a test timed out',
      [reported(1, [testEntry('failed', [problem('slow', 'TestTimeoutError')])])],
    ],
    ['no test ran', [reported(0, [testEntry('skipped')])]],
    ['the second run passes', [failedIn('a'), passes]],
    ['the second run fails another test', [failedIn('a'), failedIn('b')]],
    ['the second run fails one test more', [failedIn('a'), failedIn('a', 'b')]],
    ['the second run is not measured', [failedIn('a'), { status: 1, output: 'crash' }]],
  ] as [string, RunOutcome[]][])('writes no result when %s', async (_case, outcomes) => {
    expect(await execute([fault()], inOrder(...outcomes))).toBe(2);
    expect(errors).toEqual([expect.stringMatching(/^seeded-faults: F1: not measured, .+/)]);
    expect(existsSync(resultPath())).toBe(false);
    expect(source()).toBe(SOURCE);
  });

  it('counts a fault caught when both runs fail the same tests in any order', async () => {
    expect(await execute([fault()], inOrder(failedIn('a', 'b'), failedIn('b', 'a')))).toBe(0);
    expect(readResult()).toEqual(recorded({ F1: 'caught' }));
  });
});

describe('judge', () => {
  const mostly = <T>(usual: fc.Arbitrary<T>, rare: fc.Arbitrary<T>) =>
    fc.oneof({ weight: 12, arbitrary: usual }, { weight: 1, arbitrary: rare });
  const name = fc.constantFrom('Error', 'AssertionError', 'TestTimeoutError', 'HookTimeoutError');
  const problems = fc.array(
    name.map((kind) => problem('m', kind)),
    { minLength: 1, maxLength: 2 },
  );
  const none = fc.constant<Problem[]>([]);
  const oddState = fc.constantFrom('pending', 'queued', 'other');
  const anyTest = fc.record({
    name: fc.constant('t'),
    state: mostly(fc.constantFrom('passed', 'failed', 'skipped'), oddState),
    errors: fc.oneof(none, problems),
  });
  const anyModule = fc.record({
    file: fc.constant('f'),
    state: mostly(fc.constantFrom('passed', 'failed'), oddState),
    errors: mostly(none, problems),
    tests: fc.array(anyTest, { maxLength: 3 }),
  });
  const anyReport = fc.option(
    fc.record({
      reason: mostly(fc.constantFrom('passed', 'failed'), fc.constantFrom('interrupted', 'other')),
      unhandled: mostly(none, problems),
      modules: fc.array(anyModule, { maxLength: 2 }),
    }),
    { nil: undefined, freq: 12 },
  );
  const anyOutcome = fc.record({
    status: mostly(fc.constantFrom(0, 1), fc.constantFrom(2, 137, null)),
    signal: mostly(fc.constant(null), fc.constant('SIGKILL' as const)),
    output: fc.constant(''),
    report: anyReport,
  });

  it('calls a run caught or missed only when it finished cleanly', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(anyOutcome, ({ status, signal, output, report }) => {
        const { kind } = judge({ status, signal, output, report });
        seen.add(kind);
        if (kind === 'not-measured') return;
        const modules = report?.modules ?? [];
        const tests = modules.flatMap((entry) => entry.tests);
        expect(signal).toBeNull();
        expect(report?.unhandled).toEqual([]);
        expect(modules.flatMap((entry) => entry.errors)).toEqual([]);
        expect(
          modules.every((entry) => ['passed', 'failed', 'skipped'].includes(entry.state)),
        ).toBe(true);
        expect(tests.every((entry) => ['passed', 'failed', 'skipped'].includes(entry.state))).toBe(
          true,
        );
        expect(
          tests.flatMap((entry) => entry.errors).filter((error) => /Timeout/.test(error.name)),
        ).toEqual([]);
        const failed = tests.filter((entry) => entry.state === 'failed');
        expect(status).toBe(kind === 'failed' ? 1 : 0);
        expect(failed.length > 0).toBe(kind === 'failed');
        expect(failed.every((entry) => entry.errors.length > 0)).toBe(true);
        expect(tests.some((entry) => entry.state !== 'skipped')).toBe(true);
      }),
      { numRuns: 5000 },
    );
    expect([...seen].sort()).toEqual(['failed', 'not-measured', 'passed']);
  });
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
      errors.length = 0;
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

  it('refuses a result compared with itself', async () => {
    const before = await ran('before.json', [fault()]);
    errors.length = 0;
    expect(await compare(before, before)).toBe(2);
    expect(errors).toEqual(['seeded-faults: both results come from one run']);
  });

  it('refuses an after result made before the tree changed', async () => {
    const before = await ran('before.json', [fault()]);
    const after = await ran('after.json', [fault()]);
    write('repo/src/a.test.ts', 'export {};\n');
    errors.length = 0;
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual([
      'seeded-faults: the result after was not made on this tree, run it again',
    ]);
  });

  it('holds when only the tests changed between the runs, committed or not', async () => {
    const before = await ran('before.json', [fault()]);
    write('repo/src/a.test.ts', 'export {};\n');
    const after = await ran('after.json', [fault()]);
    git('add', '-A');
    commit('tests');
    expect(await compare(before, after)).toBe(0);
  });

  it('holds when the results are written inside the tree', async () => {
    const before = await ran('repo/before.json', [fault()]);
    write('repo/src/a.test.ts', 'export {};\n');
    const after = await ran('repo/after.json', [fault()]);
    expect(await compare(before, after)).toBe(0);
  });

  it.each([
    [
      'both were made on one tree',
      () => undefined,
      'both results were made on one tree, so the run before did not precede the change',
    ],
    [
      'no test file differs',
      () => write('repo/src/b.ts', 'export {};\n'),
      'no test file differs between the two runs, so the run before did not precede a test change',
    ],
  ])('refuses two results when %s', async (_case, between, why) => {
    const before = await ran('before.json', [fault()]);
    between();
    const after = await ran('after.json', [fault()]);
    out.length = 0;
    errors.length = 0;
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual([`seeded-faults: ${why}`]);
    expect(out).toEqual([]);
  });

  it('refuses a fault edited between the runs under the same id', async () => {
    const before = await ran('before.json', [fault()]);
    const after = await ran('after.json', [fault({ new: "first = 'y'" })]);
    errors.length = 0;
    expect(await compare(before, after)).toBe(2);
    expect(errors).toEqual(['seeded-faults: fault changed between the runs: F1']);
  });

  it('refuses a faulted file that changed between the runs', async () => {
    const before = await ran('before.json', [fault()]);
    write(`repo/${FILE}`, `${SOURCE}export const third = 3;\n`);
    git('add', '-A');
    commit('grow');
    const after = await ran('after.json', [fault()]);
    errors.length = 0;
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
      '{"run": "r", "tree": "t", "scope": ["src/a.ts"], "faults": {"F1": {"hash": "h", "verdict": "maybe"}}}',
    ],
    ['no hash', '{"run": "r", "tree": "t", "scope": ["src/a.ts"], "faults": {"F1": "caught"}}'],
    [
      'no tree',
      '{"run": "r", "scope": ["src/a.ts"], "faults": {"F1": {"hash": "h", "verdict": "caught"}}}',
    ],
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
