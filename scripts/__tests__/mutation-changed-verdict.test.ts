import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { main } from '@/scripts/gates/mutation-changed-verdict.ts';

const first = 'lib/first.ts';
const second = 'lib/second.ts';
const location = { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } };
const source = 'const value = 1;';
const dirs: string[] = [];

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'mutation-verdict-test-'));
  dirs.push(directory);
  return directory;
}

function mutants(...statuses: string[]) {
  return statuses.map((status, id) => ({
    id: String(id),
    status,
    mutatorName: 'ArithmeticOperator',
    location,
  }));
}

function report(files: Record<string, ReturnType<typeof mutants>>) {
  return {
    schemaVersion: '1.0',
    thresholds: { high: 80, low: 65 },
    files: Object.fromEntries(
      Object.entries(files).map(([file, entries]) => [
        file,
        { language: 'typescript', source, mutants: entries },
      ]),
    ),
  };
}

function deliver(
  parts: string,
  index: number,
  file: string,
  content: unknown = report({ [file]: mutants('Killed') }),
): void {
  writeFileSync(join(parts, `part-${index}.json`), JSON.stringify({ file }));
  writeFileSync(join(parts, `part-${index}.mutation-report.json`), JSON.stringify(content));
  writeFileSync(join(parts, `part-${index}.mutation-report.html`), `<html>${index}</html>`);
}

interface Run {
  parts?: string;
  files?: string[];
  skipped?: string[];
  plan?: string;
  result?: string;
  selection?: string;
}

function verdict({
  parts = temporary(),
  files = [first, second],
  skipped = [],
  plan = 'success',
  result = 'success',
  selection = JSON.stringify({ files, skipped }),
}: Run = {}) {
  const logs: string[] = [];
  const errors: string[] = [];
  const directory = temporary();
  const summaryPath = join(directory, 'summary');
  const outputPath = join(directory, 'output');
  writeFileSync(summaryPath, '');
  writeFileSync(outputPath, '');
  const code = main(['--parts', parts], {
    log: (message) => logs.push(message),
    err: (message) => errors.push(message),
    summaryPath,
    env: {
      PLAN_RESULT: plan,
      PART_RESULT: result,
      SELECTION: selection,
      GITHUB_OUTPUT: outputPath,
    },
  });
  const published = readFileSync(outputPath, 'utf8').match(/^report-directory=(.+)$/m)?.[1];
  if (published) dirs.push(published);
  return {
    code,
    out: logs.join('\n'),
    err: errors.join('\n'),
    summary: readFileSync(summaryPath, 'utf8'),
    published,
  };
}

afterEach(() => {
  for (const directory of dirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('the verdict over the parts of the changed files', () => {
  it('passes when every part delivered a passing score, and publishes the merged report', () => {
    const parts = temporary();
    deliver(parts, 0, first);
    deliver(parts, 1, second);

    const run = verdict({ parts, skipped: ['lib/later.ts'] });

    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain(`${first} 100.0% (1/1)`);
    expect(run.out).toContain(`${second} 100.0% (1/1)`);
    expect(run.summary).toContain(`| ${second} | 100.0% | 1/1 |`);
    expect(run.summary).toContain('lib/later.ts');
    expect(readdirSync(run.published ?? '').sort()).toEqual([
      'mutation-report.json',
      'part-0.mutation-report.html',
      'part-1.mutation-report.html',
    ]);
    const merged = JSON.parse(
      readFileSync(join(run.published ?? '', 'mutation-report.json'), 'utf8'),
    );
    expect(Object.keys(merged.files).sort()).toEqual([first, second]);
  });

  it('fails on one file under the threshold although the files together are above it', () => {
    const parts = temporary();
    deliver(parts, 0, first, report({ [first]: mutants(...Array(20).fill('Killed')) }));
    deliver(parts, 1, second, report({ [second]: mutants('Killed', 'Survived') }));

    const run = verdict({ parts });

    expect(run.code).toBe(1);
    expect(run.err).toContain(`${second} 50.0% (1/2)`);
    expect(run.err).toContain(`${second}:1 Survived ArithmeticOperator`);
  });

  it('passes a declaration-only part next to a scored one', () => {
    const parts = temporary();
    deliver(parts, 0, first, report({}));
    deliver(parts, 1, second);

    expect(verdict({ parts }).code).toBe(0);
  });

  it('passes when no part holds a scoreable mutant', () => {
    const parts = temporary();
    deliver(parts, 0, first, report({}));

    const run = verdict({ parts, files: [first] });

    expect(run.code, run.err).toBe(0);
    expect(run.summary).toContain('no scoreable mutants');
  });

  it('refuses a covered mutant that survived without a test running', () => {
    const parts = temporary();
    const blind = mutants('Survived').map((mutant) => ({
      ...mutant,
      coveredBy: ['0'],
      testsCompleted: 0,
    }));
    deliver(parts, 0, first, report({ [first]: blind }));

    const run = verdict({ parts, files: [first] });

    expect(run.code).toBe(2);
    expect(run.err).toContain('without a single test running');
    expect(run.published).toBeUndefined();
  });
});

describe('a part that did not deliver', () => {
  it.each(['failure', 'cancelled', 'skipped', ''])(
    'fails and names the missing part when the parts ended "%s"',
    (result) => {
      const parts = temporary();
      deliver(parts, 0, first);

      const run = verdict({ parts, result });

      expect(run.code).toBe(2);
      expect(run.err).toContain(`part 1 (${second})`);
      expect(run.err).not.toContain(`part 0 (${first})`);
      expect(run.summary).toContain(`part 1 (${second})`);
      expect(run.summary).not.toContain('| File | Score');
      expect(run.published).toBeUndefined();
    },
  );

  it('fails a missing part even when the job result claims success', () => {
    const run = verdict();

    expect(run.code).toBe(2);
    expect(run.err).toContain(`part 0 (${first})`);
    expect(run.err).toContain(`part 1 (${second})`);
  });

  it.each(['failure', 'cancelled'])(
    'fails when the parts ended %s although every report arrived',
    (result) => {
      const parts = temporary();
      deliver(parts, 0, first);
      deliver(parts, 1, second);

      const run = verdict({ parts, result });

      expect(run.code).toBe(2);
      expect(run.err).toContain(`the mutation parts ended ${result}`);
      expect(run.published).toBeUndefined();
    },
  );

  it.each([
    ['a report that is not JSON', 'mutation-report.json', '{'],
    ['a report with an invalid structure', 'mutation-report.json', '{"files":{}}'],
    ['an empty HTML report', 'mutation-report.html', ''],
    ['a receipt for another file', 'json', JSON.stringify({ file: first })],
  ])('names a part that delivered %s', (_name, suffix, content) => {
    const parts = temporary();
    deliver(parts, 0, first);
    deliver(parts, 1, second);
    writeFileSync(join(parts, `part-1.${suffix}`), content);

    const run = verdict({ parts });

    expect(run.code).toBe(2);
    expect(run.err).toContain(`part 1 (${second})`);
  });

  it('names a part whose report holds another file', () => {
    const parts = temporary();
    deliver(parts, 0, first);
    deliver(parts, 1, second, report({ 'lib/other.ts': mutants('Killed') }));

    const run = verdict({ parts });

    expect(run.code).toBe(2);
    expect(run.err).toContain(`part 1 (${second})`);
  });

  it('refuses two selected files that share one report key', () => {
    const files = ['lib/nested\\value.ts', 'lib/nested/value.ts'];
    const parts = temporary();
    for (const [index, file] of files.entries()) deliver(parts, index, file, report({}));

    const run = verdict({ parts, files });

    expect(run.code).toBe(2);
    expect(run.err).toContain('share a native report key');
  });
});

describe('the plan the verdict stands on', () => {
  it.each(['failure', 'cancelled', 'skipped', ''])(
    'fails when the plan job ended "%s", even with an empty selection',
    (plan) => {
      const run = verdict({ plan, files: [], result: 'skipped' });

      expect(run.code).toBe(2);
      expect(run.err).toContain('the plan job ended');
    },
  );

  it.each([
    '',
    'not json',
    '{}',
    JSON.stringify({ files: Array.from({ length: 7 }, (_, i) => `lib/${i}.ts`), skipped: [] }),
  ])('fails on the selection %j', (selection) => {
    const run = verdict({ selection });

    expect(run.code).toBe(2);
    expect(run.err).toContain('selection');
  });

  it('ends green and prints the reason when there is nothing to mutate', () => {
    const run = verdict({ files: [], result: 'skipped' });

    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain('nothing to mutate');
    expect(run.summary).toContain('nothing to mutate');
  });

  it.each(['failure', 'cancelled'])('fails an empty selection whose parts ended %s', (result) => {
    expect(verdict({ files: [], result }).code).toBe(2);
  });
});
