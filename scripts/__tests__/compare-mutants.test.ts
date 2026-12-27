import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';
import {
  compareReports,
  coveredFiles,
  type MutantRun,
  type MutationReport,
  main,
  type RunMutants,
} from '@/scripts/gates/compare-mutants';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = 'scripts/gates/compare-mutants.ts';
const FILE = 'features/a/a.ts';
const OTHER = 'features/a/b.ts';
const SOURCE = 'export const a = (x: number) => x > 0;\n';
const USAGE =
  'usage: compare-mutants scope <coverage-summary.json> | compare-mutants <base-ref> <scope.txt>';

type Mutant = MutationReport['files'][string]['mutants'][number];

const TEST_ID = 't1';

const EVIDENCE: Record<string, Partial<Mutant>> = {
  Killed: { killedBy: [TEST_ID], statusReason: 'expected 1 to be 2', testsCompleted: 1 },
  Survived: { testsCompleted: 1 },
};

function mutant(status: string, over: Partial<Mutant> = {}): Mutant {
  return {
    id: '1',
    status,
    ...EVIDENCE[status],
    mutatorName: 'ConditionalExpression',
    replacement: 'false',
    location: { start: { line: 1, column: 33 }, end: { line: 1, column: 38 } },
    ...over,
  };
}

const at = (line: number): Mutant['location'] => ({
  start: { line, column: 1 },
  end: { line, column: 2 },
});

function report(files: Record<string, Mutant[]>, source = SOURCE): MutationReport {
  return {
    schemaVersion: '1.0',
    thresholds: { high: 80, low: 60 },
    testFiles: { 'features/a/a.test.ts': { tests: [{ id: TEST_ID, name: 'a > holds' }] } },
    files: Object.fromEntries(
      Object.entries(files).map(([file, mutants]) => [
        file,
        { language: 'typescript', source, mutants },
      ]),
    ),
  };
}

let root = '';
let out: string[] = [];
let errors: string[] = [];

function write(name: string, body: string): string {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return path;
}

function run(argv: readonly string[], runMutants?: RunMutants): Promise<number> {
  return main(argv, {
    cwd: root,
    log: (line) => out.push(line),
    err: (line) => errors.push(line),
    ...(runMutants ? { run: runMutants } : {}),
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'compare-mutants-'));
  out = [];
  errors = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('compareReports', () => {
  it('holds when every detected mutant stays detected', () => {
    const both = report({
      [FILE]: [mutant('Killed'), mutant('Killed', { location: at(2) })],
    });
    expect(compareReports(both, both, [FILE])).toEqual({
      kind: 'held',
      detected: 2,
      mutants: 2,
    });
  });

  it('reports a killed mutant that now survives', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed')] }),
      report({ [FILE]: [mutant('Survived')] }),
      [FILE],
    );
    expect(result).toEqual({
      kind: 'lost',
      mutants: ['features/a/a.ts:1:33 ConditionalExpression Killed -> Survived false'],
    });
  });

  it('reports a killed mutant that lost its coverage', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed')] }),
      report({ [FILE]: [mutant('NoCoverage')] }),
      [FILE],
    );
    expect(result.kind).toBe('lost');
  });

  const STATUSES = [
    'Killed',
    'Survived',
    'NoCoverage',
    'Timeout',
    'RuntimeError',
    'CompileError',
    'Ignored',
    'Pending',
    'SomethingNew',
  ] as const;
  const NOT_MEASURED_AFTER = {
    Timeout: 'not-measured',
    RuntimeError: 'not-measured',
    CompileError: 'not-measured',
    Ignored: 'not-measured',
    Pending: 'not-measured',
    SomethingNew: 'not-measured',
  } as const;
  const ALL_NOT_MEASURED = {
    Killed: 'not-measured',
    Survived: 'not-measured',
    NoCoverage: 'not-measured',
    ...NOT_MEASURED_AFTER,
  } as const;
  const DETECTED_BEFORE = {
    Killed: 'held',
    Survived: 'lost',
    NoCoverage: 'lost',
    ...NOT_MEASURED_AFTER,
  } as const;
  const UNDETECTED_BEFORE = {
    Killed: 'held',
    Survived: 'held',
    NoCoverage: 'held',
    ...NOT_MEASURED_AFTER,
  } as const;
  const TABLE: Record<
    (typeof STATUSES)[number],
    Record<(typeof STATUSES)[number], 'held' | 'lost' | 'not-measured'>
  > = {
    Killed: DETECTED_BEFORE,
    Survived: UNDETECTED_BEFORE,
    NoCoverage: UNDETECTED_BEFORE,
    Timeout: ALL_NOT_MEASURED,
    RuntimeError: ALL_NOT_MEASURED,
    CompileError: ALL_NOT_MEASURED,
    Ignored: ALL_NOT_MEASURED,
    Pending: ALL_NOT_MEASURED,
    SomethingNew: ALL_NOT_MEASURED,
  };

  const anchor = () => mutant('Killed', { location: at(9) });
  const verdictOf = (old: Mutant, current: Mutant): string => {
    const result = compareReports(
      report({ [FILE]: [anchor(), old] }),
      report({ [FILE]: [anchor(), current] }),
      [FILE],
    );
    return result.kind === 'incomparable' ? result.reason : result.kind;
  };

  it.each(STATUSES.flatMap((old) => STATUSES.map((current) => [old, current] as const)))(
    'judges %s before and %s after by the table',
    (old, current) => {
      expect(verdictOf(mutant(old), mutant(current))).toBe(TABLE[old][current]);
    },
  );

  it.each([
    ['Killed with no test', mutant('Killed', { killedBy: [] })],
    ['Killed by no listed test', mutant('Killed', { killedBy: ['gone'] })],
    ['Killed with no reason', mutant('Killed', { statusReason: undefined })],
    [
      'Killed by a test timeout',
      mutant('Killed', { statusReason: 'Test timed out in 5000ms.\nIf this is a long test' }),
    ],
    [
      'Killed by a hook timeout',
      mutant('Killed', { statusReason: '\u001b[31mHook timed out in 10000ms.' }),
    ],
    ['Survived with no test run', mutant('Survived', { testsCompleted: 0 })],
    ['Survived with no test count', mutant('Survived', { testsCompleted: undefined })],
  ])('does not measure a mutant that is %s, on either side', (_case, odd) => {
    for (const other of [mutant('Killed'), mutant('Survived')]) {
      expect(verdictOf(odd, other)).toBe('not-measured');
      expect(verdictOf(other, odd)).toBe('not-measured');
    }
  });

  it('holds only when every mutant of both runs was measured', () => {
    const measured = new Set(['Killed', 'Survived', 'NoCoverage']);
    const status = fc.oneof(
      { weight: 6, arbitrary: fc.constantFrom('Killed', 'Survived', 'NoCoverage') },
      { weight: 1, arbitrary: fc.constantFrom(...STATUSES) },
      { weight: 1, arbitrary: fc.string({ minLength: 1 }) },
    );
    const side = fc.array(status, { minLength: 3, maxLength: 3 });
    const seen = new Set<string>();
    const reportOf = (statuses: readonly string[]) =>
      report({
        [FILE]: [anchor(), ...statuses.map((value, line) => mutant(value, { location: at(line) }))],
      });
    fc.assert(
      fc.property(side, side, (old, current) => {
        const result = compareReports(reportOf(old), reportOf(current), [FILE]);
        seen.add(result.kind);
        const all = [...old, ...current].every((value) => measured.has(value));
        expect(result.kind === 'incomparable').toBe(!all);
        const dropped = old.some((value, line) => value === 'Killed' && current[line] !== 'Killed');
        expect(result.kind === 'held').toBe(all && !dropped);
      }),
      { numRuns: 2000 },
    );
    expect([...seen].sort()).toEqual(['held', 'incomparable', 'lost']);
  });

  it('names the lost and the unmeasured mutants together', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed'), mutant('RuntimeError', { location: at(2) })] }),
      report({ [FILE]: [mutant('Survived'), mutant('Survived', { location: at(2) })] }),
      [FILE],
    );
    expect(result).toEqual({
      kind: 'incomparable',
      reason: 'not-measured',
      detail:
        '1 mutant result(s) not measured: take their files out of the scope and prove them with faults:run',
      lines: [
        'features/a/a.ts:2:1 ConditionalExpression before RuntimeError',
        'lost features/a/a.ts:1:33 ConditionalExpression Killed -> Survived false',
      ],
    });
  });

  it('ignores renumbered ids', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed', { id: '1' })] }),
      report({ [FILE]: [mutant('Killed', { id: '907' })] }),
      [FILE],
    );
    expect(result.kind).toBe('held');
  });

  it('refuses a different mutant set', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed')] }),
      report({ [FILE]: [mutant('Killed'), mutant('Killed', { location: at(2) })] }),
      [FILE],
    );
    expect(result).toEqual({
      kind: 'incomparable',
      reason: 'mutant-set-differs',
      detail: '0 only before, 1 only after; first: features/a/a.ts:2:1 ConditionalExpression',
    });
  });

  it('counts each copy of a repeated mutant', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed'), mutant('Killed')] }),
      report({ [FILE]: [mutant('Survived'), mutant('Killed')] }),
      [FILE],
    );
    expect(result).toEqual({
      kind: 'lost',
      mutants: ['features/a/a.ts:1:33 ConditionalExpression Killed -> Survived false'],
    });
  });

  it('refuses a report with no mutant', () => {
    const full = report({ [FILE]: [mutant('Killed')] });
    expect(compareReports(full, report({}), [FILE])).toEqual({
      kind: 'incomparable',
      reason: 'no-mutants',
      detail: 'the after report has no mutant',
    });
    expect(compareReports(report({ [FILE]: [] }), full, [FILE])).toMatchObject({
      reason: 'no-mutants',
      detail: 'the before report has no mutant',
    });
  });

  it('refuses a file outside the scope', () => {
    const both = report({ [FILE]: [mutant('Killed')], [OTHER]: [mutant('Killed')] });
    expect(compareReports(both, both, [FILE])).toEqual({
      kind: 'incomparable',
      reason: 'file-outside-scope',
      detail: 'features/a/b.ts is in the before report and not in the scope',
    });
  });

  it('refuses a changed source', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed')] }),
      report({ [FILE]: [mutant('Killed')] }, `${SOURCE}\n`),
      [FILE],
    );
    expect(result).toEqual({
      kind: 'incomparable',
      reason: 'source-differs',
      detail: 'features/a/a.ts changed between the two runs',
    });
  });

  it('refuses two runs that detected nothing', () => {
    const both = report({
      [FILE]: [mutant('Survived'), mutant('NoCoverage', { location: at(2) })],
    });
    expect(compareReports(both, both, [FILE])).toEqual({
      kind: 'incomparable',
      reason: 'nothing-detected',
      detail: 'the before run detected no mutant, so there is nothing to hold',
    });
  });

  it.each([
    ['is in no report', {}],
    ['has no mutant', { [OTHER]: [] }],
    ['only has ignored mutants', { [OTHER]: [mutant('Ignored')] }],
    ['only has invalid mutants', { [OTHER]: [mutant('CompileError')] }],
  ])('refuses a scope file that %s', (_case, extra) => {
    const both = report({ [FILE]: [mutant('Killed')], ...extra });
    expect(compareReports(both, both, [FILE, OTHER])).toEqual({
      kind: 'incomparable',
      reason: 'unmeasured-file',
      detail:
        'no mutant ran in features/a/b.ts: take it out of the scope and prove it with faults:run',
    });
  });
});

describe('no held verdict without a measurement', () => {
  const measured = { killedBy: [TEST_ID], statusReason: 'expected false to be true' };

  it.each([
    ['Timeout', {}],
    ['RuntimeError', {}],
    ['CompileError', {}],
    ['Ignored', {}],
    ['Pending', {}],
    ['Killed', { killedBy: undefined }],
    ['Killed', { killedBy: ['not a test'] }],
    ['Killed', { statusReason: undefined }],
    ['Killed', { statusReason: 'Test timed out in 5000ms.' }],
    ['Killed', { statusReason: 'Hook timed out in 10000ms.' }],
    ['Killed', { statusReason: 'error outside a test: setup broke' }],
    ['Survived', { testsCompleted: 0 }],
  ])('does not hold on a %s mutant with %o', (status, over) => {
    const before = report({ [FILE]: [mutant('Killed', measured)] });
    const after = report({ [FILE]: [mutant(status, { ...measured, ...over })] });
    expect(compareReports(before, after, [FILE])).toMatchObject({
      kind: 'incomparable',
      reason: 'not-measured',
    });
  });
});

describe('the compare configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('runs every mutant of the listed files and reuses no earlier result', async () => {
    vi.stubEnv('STRYKER_COMPARE_FILES', JSON.stringify(['app/[slug]/a.ts']));
    vi.stubEnv('STRYKER_COMPARE_REPORT', '/tmp/report.json');
    vi.stubEnv('STRYKER_COMPARE_SANDBOX', '.stryker-tmp/compare');
    const { default: config } = await import(
      pathToFileURL(resolve('stryker-compare.config.mjs')).href
    );
    expect(config).toMatchObject({
      incremental: false,
      force: true,
      mutate: ['app/[[]slug[]]/a.ts'],
      jsonReporter: { fileName: '/tmp/report.json' },
      tempDirName: '.stryker-tmp/compare',
      ignoreStatic: false,
    });
    expect(config.reporters).toContain('json');
    expect(config.thresholds.break).toBeNull();
  });
});

describe('compare-mutants command', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const TEST_FILE = 'features/a/a.test.ts';
  const STRICT = 'expect(a(1)).toBe(true);\n';
  const WEAK = 'a(1);\n';

  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: root, env: hermeticEnv(), encoding: 'utf8' });

  function committed(files: Record<string, string>): void {
    git('init', '-q');
    for (const [file, body] of Object.entries(files)) write(file, body);
    git('add', '-A');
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
      'seed',
    );
  }

  const byAssertion = (content: string): Mutant[] => [
    mutant(content.includes('expect(') ? 'Killed' : 'Survived'),
  ];

  function runner(mutantsFor: (test: string) => Mutant[] = byAssertion) {
    return vi.fn(async ({ dir, report: path }: MutantRun) => {
      const test = readFileSync(join(dir, TEST_FILE), 'utf8');
      writeFileSync(path, JSON.stringify(report({ [FILE]: mutantsFor(test) })));
    });
  }

  const measure = (runMutants: RunMutants, ref = 'HEAD', scope = `${FILE}\n`) =>
    run([ref, write('scope.txt', scope)], runMutants);

  beforeEach(() => {
    committed({ [FILE]: SOURCE, [TEST_FILE]: STRICT, [OTHER]: SOURCE });
    write(TEST_FILE, `${STRICT}\n`);
  });

  it('makes both reports itself, before from the base and after from the tree', async () => {
    const runMutants = runner();
    expect(await measure(runMutants)).toBe(0);
    expect(out).toEqual(['held: 1 detected mutants still detected (1 mutants)']);
    expect(runMutants.mock.calls.map(([{ files }]) => files)).toEqual([[FILE], [FILE], [FILE]]);
    expect(runMutants.mock.calls[1]?.[0].dir).toBe(root);
    expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1);
  });

  it('judges a scope line by the file it names', async () => {
    const runMutants = runner();
    expect(await measure(runMutants, 'HEAD', './features/a/../a/a.ts\n')).toBe(0);
    expect(runMutants.mock.calls[0]?.[0].files).toEqual([FILE]);
  });

  it.each([
    ['nothing changed', () => undefined],
    ['only a file that is not a test changed', () => write('notes.md', 'x\n')],
  ])('measures nothing when %s since the base', async (_case, change) => {
    write(TEST_FILE, STRICT);
    change();
    const runMutants = runner();
    expect(await run(['HEAD', write('scope.txt', `${FILE}\n`)], runMutants)).toBe(2);
    expect(errors).toEqual([
      'compare-mutants: no test file differs from HEAD, so the run before would measure the change itself',
    ]);
    expect(runMutants).not.toHaveBeenCalled();
  });

  it('does not hold a mutant that one of two runs after the change lets survive', async () => {
    let call = 0;
    const flaky = runner(() => [mutant(++call === 3 ? 'Survived' : 'Killed')]);
    expect(await measure(flaky)).toBe(1);
    expect(errors[0]).toBe('lost: 1 mutant(s) no longer detected');
    expect(out).toEqual([]);
  });

  it('reports the mutant that survives once the assertion is gone', async () => {
    write(TEST_FILE, WEAK);
    expect(await measure(runner())).toBe(1);
    expect(errors).toEqual([
      'lost: 1 mutant(s) no longer detected',
      '  features/a/a.ts:1:33 ConditionalExpression Killed -> Survived false',
    ]);
  });

  it('refuses reports that were made elsewhere', async () => {
    const stale = write('stale.json', JSON.stringify(report({ [FILE]: [mutant('Killed')] })));
    const runMutants = runner();
    expect(await run([stale, stale, write('scope.txt', `${FILE}\n`)], runMutants)).toBe(2);
    expect(errors).toEqual([USAGE]);
    expect(runMutants).not.toHaveBeenCalled();
  });

  it.each([
    ['a changed production file', () => write(FILE, `${SOURCE}\n`), `${FILE} differs from HEAD`],
    ['a file that the base lacks', () => write('features/a/new.ts', SOURCE), 'differs from HEAD'],
  ])('refuses %s before any run', async (_case, change, detail) => {
    change();
    const runMutants = runner();
    const scope = _case.includes('lacks') ? 'features/a/new.ts\n' : `${FILE}\n`;
    expect(await measure(runMutants, 'HEAD', scope)).toBe(2);
    expect(errors[0]).toContain(detail);
    expect(runMutants).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown base', 'no-such-ref', `${FILE}\n`, 'unknown base no-such-ref'],
    ['a scope file that does not exist', 'HEAD', 'features/a/typo.ts\n', 'features/a/typo.ts'],
  ])('refuses %s before any run', async (_case, ref, scope, detail) => {
    const runMutants = runner();
    expect(await measure(runMutants, ref, scope)).toBe(2);
    expect(errors[0]).toContain(detail);
    expect(runMutants).not.toHaveBeenCalled();
  });

  it.each([
    ['detected nothing', () => [mutant('Survived')], `${FILE}\n`, 'nothing-detected'],
    ['measured no scope file', () => [mutant('Killed')], `${FILE}\n${OTHER}\n`, 'unmeasured-file'],
  ])('stops after a first run that %s', async (_case, mutantsFor, scope, reason) => {
    const runMutants = runner(mutantsFor);
    expect(await measure(runMutants, 'HEAD', scope)).toBe(2);
    expect(errors[0]).toContain(`incomparable: ${reason}: `);
    expect(runMutants).toHaveBeenCalledTimes(1);
    expect(out).toEqual([]);
  });

  const SIGNAL_WAIT_MS = 30_000;
  const SIGNAL_POLL_MS = 50;
  const HOOK_POLLS = SIGNAL_WAIT_MS / SIGNAL_POLL_MS;
  const HOOK_POLL_SECONDS = SIGNAL_POLL_MS / 1000;

  it.each([
    ['SIGINT', 'group'],
    ['SIGTERM', 'group'],
    ['SIGTERM', 'process'],
    ['SIGHUP', 'group'],
  ] as const)('leaves no worktree after %s to the %s while git adds it', async (signal, target) => {
    const marker = join(root, 'adding');
    const release = join(root, 'release');
    const hook = write(
      '.git/hooks/post-checkout',
      [
        '#!/bin/sh',
        `: > '${marker}'`,
        'polls=0',
        `while [ -e '${marker}' ] && [ ! -e '${release}' ] && [ "$polls" -lt ${HOOK_POLLS} ]; do`,
        `  sleep ${HOOK_POLL_SECONDS}`,
        '  polls=$((polls + 1))',
        'done',
        '',
      ].join('\n'),
    );
    chmodSync(hook, 0o755);
    const temporary = join(root, 'tmp');
    mkdirSync(temporary);
    const loader = pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href;
    const child = spawn(
      process.execPath,
      ['--import', loader, resolve(SCRIPT), 'HEAD', write('scope.txt', `${FILE}\n`)],
      {
        cwd: root,
        detached: true,
        env: hermeticEnv({ TMPDIR: temporary, TSX_TSCONFIG_PATH: resolve('tsconfig.json') }),
      },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const closed = new Promise<number | null>((done) => child.on('close', (code) => done(code)));
    onTestFinished(() => {
      if (child.exitCode === null && child.signalCode === null) {
        process.kill(-Number(child.pid), 'SIGKILL');
      }
    });
    await vi.waitFor(() => expect(existsSync(marker)).toBe(true), {
      timeout: SIGNAL_WAIT_MS,
      interval: SIGNAL_POLL_MS,
    });
    process.kill(target === 'group' ? -Number(child.pid) : Number(child.pid), signal);
    writeFileSync(release, '');
    expect(await closed).toBe(2);
    expect(stderr).toContain(
      target === 'process' ? 'compare-mutants: interrupted' : 'compare-mutants: ',
    );
    expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1);
    expect(readdirSync(temporary).filter((name) => name.startsWith('compare-'))).toEqual([]);
  });

  it('removes the base copy when a run fails', async () => {
    const runMutants = vi.fn(async () => {
      throw new Error('Stryker stopped with exit 1');
    });
    expect(await measure(runMutants)).toBe(2);
    expect(errors).toEqual(['compare-mutants: Stryker stopped with exit 1']);
    expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1);
  });

  it('refuses an invalid report from a run', async () => {
    const runMutants = vi.fn(async ({ report: path }: MutantRun) => {
      writeFileSync(path, '{"files": 1}');
    });
    expect(await measure(runMutants)).toBe(2);
    expect(errors[0]).toContain('compare-mutants: invalid report ');
  });

  it('exits 2 on an empty scope', async () => {
    const scope = write('scope.txt', '\n \n');
    expect(await run(['HEAD', scope], runner())).toBe(2);
    expect(errors).toEqual([`compare-mutants: empty scope ${scope}`]);
  });

  it.each([[[]], [['scope']], [['a']], [['a', 'b', 'c']]])(
    'exits 2 with the usage line on %j',
    async (argv) => {
      expect(await run(argv)).toBe(2);
      expect(errors).toEqual([USAGE]);
    },
  );

  it('lists only executed files', async () => {
    const summary = {
      total: { statements: { covered: 3 } },
      [join(root, OTHER)]: { statements: { covered: 3 } },
      [join(root, FILE)]: { statements: { covered: 0 } },
    };
    expect(coveredFiles(summary, root)).toEqual([OTHER]);
    expect(await run(['scope', write('summary.json', JSON.stringify(summary))])).toBe(0);
    expect(out).toEqual([OTHER]);
    expect(errors).toEqual([]);
  });

  it('leaves executed test support out of the scope', () => {
    const summary = {
      total: { statements: { covered: 6 } },
      [join(root, 'features/a/a.setup.tsx')]: { statements: { covered: 3 } },
      [join(root, OTHER)]: { statements: { covered: 3 } },
    };
    expect(coveredFiles(summary, root)).toEqual([OTHER]);
  });

  it('exits 2 on a coverage summary with no executed file', async () => {
    const summary = {
      total: { statements: { covered: 3 } },
      [join(root, FILE)]: { statements: { covered: 0 } },
    };
    expect(await run(['scope', write('summary.json', JSON.stringify(summary))])).toBe(2);
    expect(errors).toEqual(['compare-mutants: coverage summary lists no executed file']);
    expect(out).toEqual([]);
  });

  it('exits 2 on an invalid coverage summary', async () => {
    const path = write('summary.json', JSON.stringify({ [join(root, FILE)]: {} }));
    expect(await run(['scope', path])).toBe(2);
    expect(errors[0]).toContain(`compare-mutants: invalid coverage summary ${path}: `);
  });

  it('sets the process exit code when run as a command', () => {
    const missing = join(root, 'absent.txt');
    const result = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, 'HEAD', missing], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(`compare-mutants: cannot read ${missing}: ENOENT`);
  });
});
