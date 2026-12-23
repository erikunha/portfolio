import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  assessChanged,
  type ChangedMutant,
  type ChangedReport,
  formatSurvivors,
  inMutateSet,
  listChangedFiles,
  main,
  parseNumstat,
  SURVIVOR_LIST_LIMIT,
  selectChangedSources,
  sourceFor,
} from '@/scripts/gates/check-mutation-changed.ts';
import strykerConfig from '@/stryker.config.mjs';

const mutate = strykerConfig.mutate;
const present = new Set([
  'lib/a.ts',
  'lib/b.ts',
  'lib/c.ts',
  'features/links/model/relative-time.ts',
  'app/api/ask/route.ts',
  'app/page.tsx',
  'components/Button.ts',
  'lib/index.ts',
]);
const exists = (path: string) => present.has(path);
const change = (path: string, lines = 1) => ({ path, lines });

describe('inMutateSet glob matching', () => {
  it('lets ** cross directories and * stay inside one', () => {
    expect(inMutateSet('lib/a.ts', ['lib/**/*.ts'])).toBe(true);
    expect(inMutateSet('lib/deep/er/a.ts', ['lib/**/*.ts'])).toBe(true);
    expect(inMutateSet('lib/deep/a.ts', ['lib/*.ts'])).toBe(false);
  });

  it('escapes the dot so .ts does not match xts', () => {
    expect(inMutateSet('lib/a.xts', ['lib/*.ts'])).toBe(false);
  });
});

describe('inMutateSet against the Stryker config', () => {
  it('takes source files under the mutate globs', () => {
    expect(inMutateSet('features/links/model/relative-time.ts', mutate)).toBe(true);
    expect(inMutateSet('app/api/ask/route.ts', mutate)).toBe(true);
  });

  it('leaves out tests, index files, other directories and non-ts files', () => {
    expect(inMutateSet('features/links/model/relative-time.test.ts', mutate)).toBe(false);
    expect(inMutateSet('lib/foo.spec.ts', mutate)).toBe(false);
    expect(inMutateSet('lib/index.ts', mutate)).toBe(false);
    expect(inMutateSet('lib/deep/index.ts', mutate)).toBe(false);
    expect(inMutateSet('components/Button.ts', mutate)).toBe(false);
    expect(inMutateSet('app/page.tsx', mutate)).toBe(false);
    expect(inMutateSet('lib/readme.md', mutate)).toBe(false);
  });

  it('lets a later negation win and a later inclusion re-admit', () => {
    expect(inMutateSet('lib/a.ts', ['lib/**/*.ts', '!lib/a.ts'])).toBe(false);
    expect(inMutateSet('lib/a.ts', ['!lib/a.ts', 'lib/**/*.ts'])).toBe(true);
  });
});

describe('sourceFor', () => {
  it('keeps a source path and maps a test to its sibling source', () => {
    expect(sourceFor('lib/a.ts', exists)).toBe('lib/a.ts');
    expect(sourceFor('lib/a.test.ts', exists)).toBe('lib/a.ts');
    expect(sourceFor('lib/a.spec.ts', exists)).toBe('lib/a.ts');
  });

  it('drops a test whose sibling source does not exist', () => {
    expect(sourceFor('lib/gone.test.ts', exists)).toBeNull();
  });
});

describe('selectChangedSources', () => {
  const options = { mutate, exists, maxFiles: 6 };

  it('returns nothing when no changed file is covered by the config', () => {
    const picked = selectChangedSources(
      [change('app/page.tsx'), change('docs/x.md'), change('lib/index.ts')],
      options,
    );
    expect(picked).toEqual({ files: [], skipped: [] });
  });

  it('returns nothing for an empty diff', () => {
    expect(selectChangedSources([], options)).toEqual({ files: [], skipped: [] });
  });

  it('selects changed sources and sorts them', () => {
    const picked = selectChangedSources([change('lib/b.ts'), change('lib/a.ts')], options);
    expect(picked.files).toEqual(['lib/a.ts', 'lib/b.ts']);
  });

  it('selects the source of a changed test so a weakened test is judged', () => {
    const picked = selectChangedSources([change('lib/a.test.ts')], options);
    expect(picked.files).toEqual(['lib/a.ts']);
  });

  it('lists a source once when the source and its test both changed', () => {
    const picked = selectChangedSources([change('lib/a.ts'), change('lib/a.test.ts')], options);
    expect(picked.files).toEqual(['lib/a.ts']);
  });

  it('drops a source that no longer exists at HEAD', () => {
    expect(selectChangedSources([change('lib/deleted.ts')], options).files).toEqual([]);
  });

  it('keeps the most-changed files past the cap and names the skipped ones', () => {
    const picked = selectChangedSources(
      [change('lib/a.ts', 5), change('lib/b.ts', 50), change('lib/c.ts', 20)],
      { ...options, maxFiles: 2 },
    );
    expect(picked.files).toEqual(['lib/b.ts', 'lib/c.ts']);
    expect(picked.skipped).toEqual(['lib/a.ts']);
  });

  it('adds a source and its test lines together when ranking past the cap', () => {
    const picked = selectChangedSources(
      [change('lib/a.ts', 5), change('lib/a.test.ts', 40), change('lib/b.ts', 30)],
      { ...options, maxFiles: 1 },
    );
    expect(picked.files).toEqual(['lib/a.ts']);
    expect(picked.skipped).toEqual(['lib/b.ts']);
  });

  it('breaks a tie on the path so the selection is stable', () => {
    const picked = selectChangedSources([change('lib/b.ts', 3), change('lib/a.ts', 3)], {
      ...options,
      maxFiles: 1,
    });
    expect(picked.files).toEqual(['lib/a.ts']);
  });
});

describe('parseNumstat', () => {
  it('adds the added and removed lines and keeps the path', () => {
    expect(parseNumstat('3\t2\tlib/a.ts\n10\t0\tlib/b.ts\n')).toEqual([
      { path: 'lib/a.ts', lines: 5 },
      { path: 'lib/b.ts', lines: 10 },
    ]);
  });

  it('counts a binary file as zero lines', () => {
    expect(parseNumstat('-\t-\tlib/img.ts')).toEqual([{ path: 'lib/img.ts', lines: 0 }]);
  });
});

describe('parseNumstat with rename detection', () => {
  it('reads a renamed file as its new path with the old path and the changed lines', () => {
    const text = '3\t1\t\0lib/a.ts\0lib/server/a.ts\0'.concat('2\t0\tlib/b.ts\0');
    expect(parseNumstat(text)).toEqual([
      { path: 'lib/server/a.ts', oldPath: 'lib/a.ts', lines: 4 },
      { path: 'lib/b.ts', lines: 2 },
    ]);
  });
});

describe('selectChangedSources with import-only diffs', () => {
  const options = { mutate, exists, maxFiles: 6 };

  it('skips a source whose diff only changes imports and keeps one with a real change', () => {
    const picked = selectChangedSources(
      [
        { path: 'lib/a.ts', lines: 40, importOnly: true },
        { path: 'lib/b.ts', lines: 1 },
      ],
      options,
    );
    expect(picked.files).toEqual(['lib/b.ts']);
  });

  it('skips the source of a test whose diff only changes imports', () => {
    const picked = selectChangedSources(
      [{ path: 'lib/a.test.ts', lines: 6, importOnly: true }],
      options,
    );
    expect(picked.files).toEqual([]);
  });

  it('still selects a source when its test changed for real and its own diff is import-only', () => {
    const picked = selectChangedSources(
      [
        { path: 'lib/a.ts', lines: 6, importOnly: true },
        { path: 'lib/a.test.ts', lines: 3 },
      ],
      options,
    );
    expect(picked.files).toEqual(['lib/a.ts']);
  });
});

describe('listChangedFiles against a real move', { timeout: 60_000 }, () => {
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim();
  const write = (root: string, path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const names = ['alpha', 'beta', 'gamma', 'delta'];
  const body = Array.from(
    { length: 12 },
    (_, i) => `export const total${i} = ${names.join(' + ')} + ${i};`,
  );
  const flat = `${[...names]
    .reverse()
    .map((n) => `import { ${n} } from './${n}';`)
    .join('\n')}\n${body.join('\n')}\n`;
  const wrapped = (rows: string[]): string =>
    `${names.map((n) => `import {\n  ${n},\n} from '../../shared/kernel/deeper/${n}';`).join('\n')}\n${rows.join('\n')}\n`;

  it('marks a moved file with re-wrapped imports and an edited file apart', () => {
    const root = mkdtempSync(join(tmpdir(), 'mutation-changed-'));
    git(root, 'init', '-q', '-b', 'main');
    write(root, 'lib/spectrum.ts', flat);
    write(root, 'lib/edited.ts', flat);
    write(root, 'lib/repointed.ts', "import { a } from './a';\nexport const x = a;\n");
    write(root, 'lib/changed.ts', "import { a } from './a';\nexport const x = a;\n");
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'chore: seed');
    git(root, 'checkout', '-q', '-b', 'move');
    mkdirSync(join(root, 'lib/format'), { recursive: true });
    renameSync(join(root, 'lib/spectrum.ts'), join(root, 'lib/format/spectrum.ts'));
    write(root, 'lib/format/spectrum.ts', wrapped(body));
    renameSync(join(root, 'lib/edited.ts'), join(root, 'lib/format/edited.ts'));
    write(root, 'lib/format/edited.ts', wrapped(body.map((row) => row.replace('+ 3;', '+ 4;'))));
    write(root, 'lib/repointed.ts', "import { a } from '../kernel/a';\nexport const x = a;\n");
    write(root, 'lib/changed.ts', "import { a } from './a';\nexport const x = a + 1;\n");
    write(root, 'lib/added.ts', 'export const added = 1;\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'refactor(lib): move');
    const byPath = Object.fromEntries(
      listChangedFiles('main', root).map((file) => [file.path, file.importOnly === true]),
    );
    expect(byPath).toEqual({
      'lib/format/spectrum.ts': true,
      'lib/format/edited.ts': false,
      'lib/repointed.ts': true,
      'lib/changed.ts': false,
      'lib/added.ts': false,
    });
  });
});

const detected = (status: string): ChangedMutant => ({
  status,
  coveredBy: ['0'],
  testsCompleted: 1,
});
const killed = detected('Killed');
const survivor = (line: number): ChangedMutant => ({
  status: 'Survived',
  mutatorName: 'ConditionalExpression',
  replacement: 'true',
  location: { start: { line } },
  coveredBy: ['0'],
  testsCompleted: 2,
});
const repeat = (mutant: ChangedMutant, count: number) =>
  Array.from({ length: count }, () => mutant);
const reportOf = (byFile: Record<string, ChangedMutant[]>): ChangedReport => ({
  files: Object.fromEntries(Object.entries(byFile).map(([file, mutants]) => [file, { mutants }])),
});

describe('assessChanged', () => {
  const floor = 65;

  it('passes files at or above the floor and lists their score', () => {
    const verdict = assessChanged(
      reportOf({ 'lib/a.ts': [...repeat(killed, 65), ...repeat(survivor(3), 35)] }),
      floor,
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.scores).toEqual([{ file: 'lib/a.ts', score: 65, detected: 65, scoreable: 100 }]);
  });

  it('fails a file below the floor, names it, and lists every surviving mutant', () => {
    const verdict = assessChanged(
      reportOf({ 'lib/a.ts': [killed, survivor(7), survivor(9)] }),
      floor,
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('lib/a.ts 33.3% (1/3)');
    expect(verdict.survivors.map((s) => s.line)).toEqual([7, 9]);
  });

  it('judges each file on its own so a strong file does not hide a weak one', () => {
    const verdict = assessChanged(
      reportOf({
        'lib/strong.ts': repeat(killed, 50),
        'lib/weak.ts': [killed, ...repeat(survivor(1), 3)],
      }),
      floor,
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('lib/weak.ts');
    expect(verdict.reason).not.toContain('lib/strong.ts');
  });

  it('counts an uncovered mutant as surviving and a timeout as killed', () => {
    const verdict = assessChanged(
      reportOf({
        'lib/a.ts': [detected('Timeout'), killed, { status: 'NoCoverage', mutatorName: 'X' }],
      }),
      floor,
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.survivors).toEqual([
      { file: 'lib/a.ts', line: 0, mutator: 'X', replacement: '', status: 'NoCoverage' },
    ]);
  });

  it('leaves errored mutants out of the score', () => {
    const verdict = assessChanged(
      reportOf({ 'lib/a.ts': [killed, killed, survivor(1), detected('CompileError')] }),
      floor,
    );
    expect(verdict.scores[0]?.scoreable).toBe(3);
  });

  it('passes a report with nothing scoreable (types or declarations only)', () => {
    const verdict = assessChanged(reportOf({ 'lib/types.ts': [detected('CompileError')] }), floor);
    expect(verdict.ok).toBe(true);
    expect(verdict.reason).toContain('no scoreable mutants');
  });

  it('fails a blind runner whatever the score is', () => {
    const blind = { ...survivor(1), testsCompleted: 0 };
    const verdict = assessChanged(reportOf({ 'lib/a.ts': [killed, blind] }), floor);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('without a single test running');
  });

  it('applies no floor when none is configured', () => {
    expect(
      assessChanged(reportOf({ 'lib/a.ts': [killed, ...repeat(survivor(1), 9)] }), null).ok,
    ).toBe(true);
  });

  it('reads the floor from the Stryker configuration', () => {
    expect(strykerConfig.thresholds.break).toBe(65);
  });
});

describe('formatSurvivors', () => {
  it('prints file, line, mutator and replacement', () => {
    const [line] = formatSurvivors([
      {
        file: 'lib/a.ts',
        line: 7,
        mutator: 'EqualityOperator',
        replacement: '>=',
        status: 'Survived',
      },
    ]);
    expect(line).toBe('  lib/a.ts:7 Survived EqualityOperator -> >=');
  });

  it('caps the list and says how many more there are', () => {
    const many = Array.from({ length: SURVIVOR_LIST_LIMIT + 5 }, (_, i) => ({
      file: 'lib/a.ts',
      line: i,
      mutator: 'M',
      replacement: '',
      status: 'Survived',
    }));
    const lines = formatSurvivors(many);
    expect(lines).toHaveLength(SURVIVOR_LIST_LIMIT + 1);
    expect(lines.at(-1)).toContain('and 5 more');
  });
});

describe('main', () => {
  it('passes and mutates nothing when the diff is empty', async () => {
    const log = vi.fn();
    const err = vi.fn();
    expect(await main(['--base', 'HEAD'], { log, err, summaryPath: undefined })).toBe(0);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('nothing to mutate'));
    expect(err).not.toHaveBeenCalled();
  });

  it('exits 2 as an infrastructure failure when the base cannot be diffed', async () => {
    const err = vi.fn();
    expect(
      await main(['--base', 'no-such-ref-for-mutation'], { err, summaryPath: undefined }),
    ).toBe(2);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('INFRA'));
  });
});

describe('wiring', () => {
  const root = process.cwd();
  const read = (path: string) => readFileSync(`${root}/${path}`, 'utf8');
  const workflow = read('.github/workflows/mutation.yml');
  const job = workflow.slice(workflow.indexOf('\n  changed-plan:'));

  async function changedConfig() {
    vi.stubEnv('STRYKER_CHANGED_RUN_DIR', '/reports');
    vi.stubEnv('STRYKER_CHANGED_FILES', '["lib/a.ts"]');
    vi.stubEnv('STRYKER_CHANGED_SANDBOX', '/sandbox');
    const configPath = fileURLToPath(
      new URL('../gates/stryker-changed.config.mjs', import.meta.url),
    );
    const changed = (await import(configPath)) as {
      default: { ignorePatterns: string[]; reporters: string[] };
    };
    return changed.default;
  }

  it('writes report files and never prints a score table an unverified run would publish', async () => {
    expect((await changedConfig()).reporters).toEqual(['html', 'json', 'changed-mutation-plan']);
  });

  it('leaves the repository policy tests out of the sandbox, which has no git history to read', async () => {
    expect((await changedConfig()).ignorePatterns).toEqual(
      expect.arrayContaining(['/__tests__/meta', '/__tests__/ci', '/scripts/__tests__']),
    );
  });

  it('exposes the script as pnpm check:mutation-changed', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['check:mutation-changed']).toBe(
      'tsx scripts/gates/check-mutation-changed.ts',
    );
  });

  it('runs on a pull request or a manual scope=changed run, with the full history and the base', () => {
    expect(job).toContain("if: github.event_name == 'pull_request' || inputs.scope == 'changed'");
    expect(job).toContain('fetch-depth: 0');
    expect(job).toContain('BASE: $' + "{{ github.event.pull_request.base.sha || 'origin/main' }}");
    expect(job).toContain('scripts/gates/mutation-changed-plan.ts --base "$BASE"');
  });

  it('is bounded by a job timeout', () => {
    expect(job).toMatch(/timeout-minutes: \d+/);
  });

  it('keeps the sharded weekly run, and a manual scope=changed run skips it', () => {
    expect(workflow).toContain(
      "if: github.event_name != 'pull_request' && inputs.scope != 'changed'",
    );
    expect(workflow).toContain('cron: "0 4 * * 0"');
    expect(workflow).toContain('run: pnpm exec stryker run scripts/gates/stryker-shard.config.mjs');
  });

  it('documents the command in AGENTS.md and the workflow in docs/07-workflows.md', () => {
    expect(read('AGENTS.md')).toContain('pnpm check:mutation-changed');
    expect(read('docs/07-workflows.md')).toContain('check:mutation-changed');
  });
});
