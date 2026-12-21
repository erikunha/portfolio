import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { classifyRange, exitCodeFor, renderClassifications } from '../baseline/classify-range';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const git = (cwd: string, ...args: string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  ).trim();

const write = (root: string, path: string, content: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

const BODY = Array.from({ length: 30 }, (_, i) => `export const value${i} = ${i};`).join('\n');
const SEED_USER = "import { value0 } from './a';\nexport const user = value0;\n";
const MOVED_USER = "import { value0 } from './server/a';\nexport const user = value0;\n";

const WIDE_NAMES = ['alpha', 'beta', 'gamma', 'delta'];
const WIDE_BODY = Array.from(
  { length: 12 },
  (_, i) => `export const total${i} = ${WIDE_NAMES.join(' + ')} + ${i};`,
).join('\n');
const WIDE_SEED = `${[...WIDE_NAMES]
  .reverse()
  .map((name) => `import { ${name} } from './${name}';`)
  .join('\n')}\n${WIDE_BODY}\n`;
const wideMoved = (body: string): string =>
  `${WIDE_NAMES.map((name) => `import {\n  ${name},\n} from '../../shared/kernel/deeper/${name}';`).join('\n')}\n${body}\n`;
const DATA_SEED = '{ "purpose": "names lib/wide.ts" }\n';
const DATA_MOVED = '{ "purpose": "names lib/server/wide.ts" }\n';
const PROSE_SEED = 'The wide module lives in lib/wide.ts.\n';
const PROSE_MOVED = 'The wide module now lives in lib/server/wide.ts, see the kernel.\n';

interface Fixture {
  root: string;
  seed: string;
  move: string;
  addB: string;
  mixed: string;
  add: string;
  wideSeed: string;
  wideMove: string;
  wideEdit: string;
}

function commit(root: string, message: string): string {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
  return git(root, 'rev-parse', 'HEAD');
}

function buildFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'baseline-classify-'));
  git(root, 'init', '-q', '-b', 'main');
  write(root, 'lib/a.ts', `${BODY}\n`);
  write(root, 'lib/user.ts', SEED_USER);
  const seed = commit(root, 'chore: seed');
  mkdirSync(join(root, 'lib/server'));
  renameSync(join(root, 'lib/a.ts'), join(root, 'lib/server/a.ts'));
  write(root, 'lib/user.ts', MOVED_USER);
  const move = commit(root, 'refactor(lib): move a under server');
  write(root, 'lib/server/b.ts', `${BODY}\n`);
  const addB = commit(root, 'feat(lib): add b');
  renameSync(join(root, 'lib/server/b.ts'), join(root, 'lib/b.ts'));
  write(root, 'lib/user.ts', `${MOVED_USER}export const more = 1;\n`);
  const mixed = commit(root, 'refactor(lib): move b and change');
  write(root, 'lib/extra.ts', 'export const extra = 1;\n');
  const add = commit(root, 'feat(lib): add extra');
  write(root, 'lib/wide.ts', WIDE_SEED);
  write(root, 'lib/wide-edit.ts', WIDE_SEED);
  write(root, 'lib/wide-extra.ts', WIDE_SEED);
  write(root, 'data.json', DATA_SEED);
  write(root, 'docs/wide.md', PROSE_SEED);
  const wideSeed = commit(root, 'chore: seed wide');
  renameSync(join(root, 'lib/wide.ts'), join(root, 'lib/server/wide.ts'));
  write(root, 'lib/server/wide.ts', wideMoved(WIDE_BODY));
  write(root, 'data.json', DATA_MOVED);
  write(root, 'docs/wide.md', PROSE_MOVED);
  const wideMove = commit(root, 'refactor(lib): move wide under server');
  renameSync(join(root, 'lib/wide-edit.ts'), join(root, 'lib/server/wide-edit.ts'));
  write(root, 'lib/server/wide-edit.ts', wideMoved(WIDE_BODY.replace('+ 3;', '+ 4;')));
  renameSync(join(root, 'lib/wide-extra.ts'), join(root, 'lib/server/wide-extra.ts'));
  write(root, 'lib/server/wide-extra.ts', wideMoved(WIDE_BODY));
  const wideEdit = commit(root, 'refactor(lib): move wide-edit and change a line');
  return { root, seed, move, addB, mixed, add, wideSeed, wideMove, wideEdit };
}

describe('classifyRange', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  let fixture: Fixture;
  beforeAll(() => {
    fixture = buildFixture();
  }, SUBPROCESS_TEST_TIMEOUT_MS);

  it('classifies a pure move with import repoints as move-only', () => {
    const [entry] = classifyRange(fixture.root, `${fixture.seed}..${fixture.move}`);
    expect(entry?.subject).toBe('refactor(lib): move a under server');
    expect(entry?.result.kind).toBe('move-only');
    expect(entry?.result.renames).toBe(1);
  });

  it('classifies a move that also edits behaviour as mixed and names the file', () => {
    const [entry] = classifyRange(fixture.root, `${fixture.addB}..${fixture.mixed}`);
    expect(entry?.result.kind).toBe('mixed');
    expect(entry?.result.reasons).toEqual(['lib/user.ts: modified beyond import paths']);
  });

  it('classifies a commit with no rename as a change, one entry per commit in order', () => {
    const entries = classifyRange(fixture.root, `${fixture.move}..${fixture.add}`);
    expect(entries.map((entry) => entry.subject)).toEqual([
      'feat(lib): add b',
      'refactor(lib): move b and change',
      'feat(lib): add extra',
    ]);
    expect(entries.map((entry) => entry.result.kind)).toEqual(['change', 'mixed', 'change']);
  });

  it('classifies a move whose imports were re-wrapped past the rename floor as move-only', () => {
    const [entry] = classifyRange(fixture.root, `${fixture.wideSeed}..${fixture.wideMove}`);
    expect(entry?.result.reasons).toEqual([]);
    expect(entry?.result.kind).toBe('move-only');
  });

  it('classifies the same move with one body line changed as mixed and names the file', () => {
    const [entry] = classifyRange(fixture.root, `${fixture.wideMove}..${fixture.wideEdit}`);
    expect(entry?.result.kind).toBe('mixed');
    expect(entry?.result.reasons).toEqual([
      expect.stringMatching(/^lib\/server\/wide-edit\.ts: renamed at \d+% similarity, below 90%$/),
    ]);
  });

  it('returns nothing for an empty range', () => {
    expect(classifyRange(fixture.root, 'HEAD..HEAD')).toEqual([]);
  });
});

describe('renderClassifications and exitCodeFor', () => {
  const entries = [
    {
      sha: 'aaaaaaa1111',
      subject: 'refactor(a): move',
      result: { kind: 'move-only' as const, renames: 2, reasons: [] },
    },
    {
      sha: 'bbbbbbb2222',
      subject: 'refactor(b): mix',
      result: {
        kind: 'mixed' as const,
        renames: 1,
        reasons: ['lib/x.ts: modified beyond import paths'],
      },
    },
  ];

  it('writes one line per commit with a short sha, the kind and the subject, and indents reasons', () => {
    const lines = renderClassifications(entries).split('\n');
    expect(lines[0]).toBe('aaaaaaa  move-only  refactor(a): move');
    expect(lines[1]).toBe('bbbbbbb  mixed      refactor(b): mix');
    expect(lines[2]).toBe('    lib/x.ts: modified beyond import paths');
  });

  it('exits 0 when no kind is required', () => {
    expect(exitCodeFor(entries, undefined)).toBe(0);
  });

  it('exits 1 when a commit is not of the required kind', () => {
    expect(exitCodeFor(entries, 'move-only')).toBe(1);
    expect(exitCodeFor(entries.slice(0, 1), 'move-only')).toBe(0);
  });

  it('exits 1 for an empty range when a kind is required, so a wrong range never reads as green', () => {
    expect(exitCodeFor([], 'move-only')).toBe(1);
  });
});
