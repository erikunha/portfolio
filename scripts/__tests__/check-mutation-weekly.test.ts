import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationReport } from '@/scripts/gates/check-mutation-kills.ts';
import { main } from '@/scripts/gates/check-mutation-weekly.ts';

const EXIT_OK = 0;
const EXIT_NO_SCORE = 1;
const EXIT_AMBIGUOUS = 2;
const DETECTED = { status: 'Killed', coveredBy: ['0'], testsCompleted: 1 };
const SURVIVOR = { status: 'Survived', coveredBy: ['0'], testsCompleted: 1 };

function report(file: string, killed: number, survived: number): MutationReport {
  return {
    files: {
      [file]: {
        mutants: [
          ...Array.from({ length: killed }, () => DETECTED),
          ...Array.from({ length: survived }, () => SURVIVOR),
        ],
      },
    },
  };
}

let directory: string;

function write(name: string, content: MutationReport | string): string {
  const path = join(directory, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
}

function run(argv: string[]) {
  const log = vi.fn();
  const err = vi.fn();
  return { code: main(argv, { log, err }), log, err };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mutation-weekly-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('weekly mutation guard', () => {
  it('prints the score and exits 0 when the job succeeded and the report is above the floor', () => {
    const path = write('report.json', report('lib/a.ts', 8, 2));
    const { code, log } = run(['--job-result', 'success', path]);
    expect(code).toBe(EXIT_OK);
    expect(log.mock.calls.flat().join('\n')).toContain('80.0%');
  });

  it.each(['cancelled', 'failure', 'skipped'])(
    'fails a run whose mutation job ended %s',
    (result) => {
      const path = write('report.json', report('lib/a.ts', 8, 2));
      const { code, err } = run(['--job-result', result, path]);
      expect(code).toBe(EXIT_NO_SCORE);
      expect(err.mock.calls.flat().join('\n')).toContain(`ended ${result}`);
    },
  );

  it('fails a run that ended with no report file', () => {
    const { code, err } = run(['--job-result', 'success', join(directory, 'missing.json')]);
    expect(code).toBe(EXIT_NO_SCORE);
    expect(err.mock.calls.flat().join('\n')).toContain('missing.json');
  });

  it('fails a run whose report cannot be parsed', () => {
    const { code } = run(['--job-result', 'success', write('report.json', '{')]);
    expect(code).toBe(EXIT_NO_SCORE);
  });

  it('fails a run whose report holds no scoreable mutant', () => {
    const { code, err } = run(['--job-result', 'success', write('report.json', { files: {} })]);
    expect(code).toBe(EXIT_NO_SCORE);
    expect(err.mock.calls.flat().join('\n')).toContain('zero scoreable mutants');
  });

  it('fails a score below the break threshold', () => {
    const { code, err } = run([
      '--job-result',
      'success',
      write('report.json', report('lib/a.ts', 1, 9)),
    ]);
    expect(code).toBe(EXIT_NO_SCORE);
    expect(err.mock.calls.flat().join('\n')).toContain('10.0%');
  });

  it('fails when no job result is given', () => {
    const { code } = run([write('report.json', report('lib/a.ts', 8, 2))]);
    expect(code).toBe(EXIT_NO_SCORE);
  });

  it('judges the union of several shard reports as one score', () => {
    const first = write('a.json', report('lib/a.ts', 9, 1));
    const second = write('b.json', report('lib/b.ts', 5, 5));
    const { code, log } = run(['--job-result', 'success', first, second]);
    expect(code).toBe(EXIT_OK);
    expect(log.mock.calls.flat().join('\n')).toContain('70.0%');
  });

  it('fails when one of several shard reports is missing', () => {
    const first = write('a.json', report('lib/a.ts', 9, 1));
    const { code, err } = run(['--job-result', 'success', first, join(directory, 'b.json')]);
    expect(code).toBe(EXIT_NO_SCORE);
    expect(err.mock.calls.flat().join('\n')).toContain('b.json');
  });

  it('fails when two shards report the same source file', () => {
    const first = write('a.json', report('lib/a.ts', 9, 1));
    const second = write('b.json', report('lib/a.ts', 9, 1));
    const { code, err } = run(['--job-result', 'success', first, second]);
    expect(code).toBe(EXIT_AMBIGUOUS);
    expect(err.mock.calls.flat().join('\n')).toContain('lib/a.ts');
  });

  it('fails when fewer reports arrive than --expect names', () => {
    const first = write('a.json', report('lib/a.ts', 9, 1));
    const { code, err } = run(['--job-result', 'success', '--expect', '2', first]);
    expect(code).toBe(EXIT_NO_SCORE);
    expect(err.mock.calls.flat().join('\n')).toContain('2 reports');
  });

  it('accepts exactly the number of reports --expect names', () => {
    const first = write('a.json', report('lib/a.ts', 9, 1));
    const second = write('b.json', report('lib/b.ts', 5, 5));
    expect(run(['--job-result', 'success', '--expect', '2', first, second]).code).toBe(EXIT_OK);
  });

  it('writes the merged report to --out', () => {
    const first = write('a.json', report('lib/a.ts', 9, 1));
    const second = write('b.json', report('lib/b.ts', 5, 5));
    const out = join(directory, 'merged.json');
    run(['--job-result', 'success', '--out', out, first, second]);
    const merged = JSON.parse(readFileSync(out, 'utf8')) as MutationReport;
    expect(Object.keys(merged.files ?? {}).sort()).toEqual(['lib/a.ts', 'lib/b.ts']);
  });
});
