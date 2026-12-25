import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  compareReports,
  coveredFiles,
  type MutationReport,
  main,
} from '@/scripts/gates/compare-mutants';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = 'scripts/gates/compare-mutants.ts';
const FILE = 'features/a/a.ts';
const OTHER = 'features/a/b.ts';
const SOURCE = 'export const a = (x: number) => x > 0;\n';

type Mutant = MutationReport['files'][string]['mutants'][number];

function mutant(status: string, over: Partial<Mutant> = {}): Mutant {
  return {
    id: '1',
    status,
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
  writeFileSync(path, body);
  return path;
}

function run(...argv: string[]): number {
  return main(argv, {
    cwd: root,
    log: (line) => out.push(line),
    err: (line) => errors.push(line),
  });
}

function compareFiles(before: MutationReport, after: MutationReport, scope = `${FILE}\n`): number {
  return run(
    write('before.json', JSON.stringify(before)),
    write('after.json', JSON.stringify(after)),
    write('scope.txt', scope),
  );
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
      [FILE]: [mutant('Killed'), mutant('Timeout', { location: at(2) })],
    });
    expect(compareReports(both, both, [FILE])).toEqual({
      kind: 'held',
      detected: 2,
      mutants: 2,
      filesWithoutMutants: [],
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

  it('reports a killed mutant that became ignored', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Killed')] }),
      report({ [FILE]: [mutant('Ignored')] }),
      [FILE],
    );
    expect(result.kind).toBe('lost');
  });

  it('counts a timeout as detected', () => {
    const result = compareReports(
      report({ [FILE]: [mutant('Timeout')] }),
      report({ [FILE]: [mutant('Killed')] }),
      [FILE],
    );
    expect(result.kind).toBe('held');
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

  it('names a scope file without mutants', () => {
    const both = report({ [FILE]: [mutant('Killed')] });
    expect(compareReports(both, both, [FILE, OTHER])).toMatchObject({
      kind: 'held',
      filesWithoutMutants: [OTHER],
    });
  });
});

describe('compare-mutants command', () => {
  it('prints held with the scope files without mutants', () => {
    const both = report({ [FILE]: [mutant('Killed'), mutant('Survived', { location: at(2) })] });
    expect(compareFiles(both, both, `${FILE}\n\n${OTHER}\n`)).toBe(0);
    expect(out).toEqual([
      'held: 1 detected mutants still detected (2 mutants)',
      'no mutants in scope file: features/a/b.ts',
    ]);
    expect(errors).toEqual([]);
  });

  it('exits 1 and lists each lost mutant on one short line', () => {
    const long = `{\n${'x'.repeat(200)}\n}`;
    const code = compareFiles(
      report({ [FILE]: [mutant('Killed', { replacement: long })] }),
      report({ [FILE]: [mutant('Survived', { replacement: long })] }),
    );
    expect(code).toBe(1);
    expect(errors).toEqual([
      'lost: 1 mutant(s) no longer detected',
      `  features/a/a.ts:1:33 ConditionalExpression Killed -> Survived { ${'x'.repeat(78)}`,
    ]);
    expect(out).toEqual([]);
  });

  it('exits 2 on incomparable reports', () => {
    const full = report({ [FILE]: [mutant('Killed')] });
    expect(compareFiles(full, report({}))).toBe(2);
    expect(errors).toEqual(['incomparable: no-mutants: the after report has no mutant']);
  });

  it('exits 2 on an invalid report', () => {
    const good = write('good.json', JSON.stringify(report({ [FILE]: [mutant('Killed')] })));
    const scope = write('scope.txt', `${FILE}\n`);
    const shaped = write('shaped.json', '{"files": 1}');
    const truncated = write('truncated.json', '{"files": {');
    const pending = write('pending.json', JSON.stringify(report({ [FILE]: [mutant('Pending')] })));
    for (const bad of [shaped, truncated, pending]) {
      errors = [];
      expect(run(good, bad, scope)).toBe(2);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(`compare-mutants: invalid report ${bad}: `);
    }
    expect(out).toEqual([]);
  });

  it('exits 2 on a missing report', () => {
    const good = write('good.json', JSON.stringify(report({ [FILE]: [mutant('Killed')] })));
    const missing = join(root, 'absent.json');
    expect(run(missing, good, write('scope.txt', `${FILE}\n`))).toBe(2);
    expect(run(good, good, join(root, 'no-scope.txt'))).toBe(2);
    expect(errors).toEqual([
      `compare-mutants: cannot read ${missing}: ENOENT`,
      `compare-mutants: cannot read ${join(root, 'no-scope.txt')}: ENOENT`,
    ]);
  });

  it('exits 2 on an empty scope', () => {
    const good = write('good.json', JSON.stringify(report({ [FILE]: [mutant('Killed')] })));
    const scope = write('scope.txt', '\n \n');
    expect(run(good, good, scope)).toBe(2);
    expect(errors).toEqual([`compare-mutants: empty scope ${scope}`]);
  });

  it.each([[[]], [['scope']], [['scope', 'a', 'b']], [['a', 'b']], [['a', 'b', 'c', 'd']]])(
    'exits 2 with the usage line on %j',
    (argv) => {
      expect(run(...argv)).toBe(2);
      expect(errors).toEqual([
        'usage: compare-mutants scope <coverage-summary.json> | compare-mutants <before.json> <after.json> <scope.txt>',
      ]);
    },
  );

  it('lists only executed files', () => {
    const summary = {
      total: { statements: { covered: 3 } },
      [join(root, OTHER)]: { statements: { covered: 3 } },
      [join(root, FILE)]: { statements: { covered: 0 } },
    };
    expect(coveredFiles(summary, root)).toEqual([OTHER]);
    expect(run('scope', write('summary.json', JSON.stringify(summary)))).toBe(0);
    expect(out).toEqual([OTHER]);
    expect(errors).toEqual([]);
  });

  it('exits 2 on a coverage summary with no executed file', () => {
    const summary = {
      total: { statements: { covered: 3 } },
      [join(root, FILE)]: { statements: { covered: 0 } },
    };
    expect(run('scope', write('summary.json', JSON.stringify(summary)))).toBe(2);
    expect(errors).toEqual(['compare-mutants: coverage summary lists no executed file']);
    expect(out).toEqual([]);
  });

  it('exits 2 on an invalid coverage summary', () => {
    const path = write('summary.json', JSON.stringify({ [join(root, FILE)]: {} }));
    expect(run('scope', path)).toBe(2);
    expect(errors[0]).toContain(`compare-mutants: invalid coverage summary ${path}: `);
  });

  it('sets the process exit code when run as a command', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, () => {
    const missing = join(root, 'absent.json');
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', SCRIPT, missing, missing, missing],
      {
        encoding: 'utf8',
      },
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(`compare-mutants: cannot read ${missing}: ENOENT`);
  });
});
