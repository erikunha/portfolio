import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate, runLine, scriptLine } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { withAnchors } from '../codegen/decisions-archive';
import { checkProblems } from '../codegen/decisions-index';
import { BASE_VARIABLE, presenceProblems, REMOVED_FILE } from '../codegen/decisions-presence';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const MONTH = 'docs/decisions/2026-12.md';
const NEXT_MONTH = 'docs/decisions/2027-01.md';
const SECTION = '## 2026-12-01, A record written as a section';
const KEPT = '- **2026-12-03** · **The kept rule holds.** It stays. Delete the line to undo.';
const LOST = '- **2026-12-02** · **The lost rule holds.** It goes. Delete the line to undo.';
const HEADER = '# Decisions 2026-12';
const NO_ORIGIN = '0000000000000000000000000000000000000000';
const REWRITTEN = 'a'.repeat(40);
const SHORT_COMMIT_LENGTH = 8;
const IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const ANCHOR = /<a id="([^"]+)"><\/a>\n- \*\*2026-12-02/;

let workspace = '';
let root = '';
let base = '';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: inheritedEnvWithIsolatedGit(),
    stdio: 'pipe',
  }).trim();
}

function write(file: string, body: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

function archive(...records: string[]): void {
  write(MONTH, withAnchors([HEADER, ...records, ''].join('\n\n')));
}

function commit(message: string): void {
  git(root, 'add', '-A');
  git(root, ...IDENTITY, 'commit', '-qm', message);
}

function lostAnchor(): string {
  const before = git(root, 'show', `${base}:${MONTH}`);
  return ANCHOR.exec(before)?.[1] ?? '';
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'decisions-presence-'));
  root = join(workspace, 'repo');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  archive(KEPT, LOST, SECTION);
  write('docs/adr/.keep', '');
  commit('base');
  base = git(root, 'rev-parse', 'HEAD');
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('decisions that are on the base', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes when every one of them is still there, beside new ones', () => {
    archive('- **2026-12-04** · **A new rule.** Added. Delete it to undo.', KEPT, LOST, SECTION);

    expect(presenceProblems(root, base)).toEqual([]);
  });

  it('refuses a deleted entry and names it, its anchor and the line that declares it', () => {
    const anchor = lostAnchor();
    archive(KEPT, SECTION);
    commit('drop an entry by accident');

    const problems = presenceProblems(root, base);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('The lost rule holds.');
    expect(problems[0]).toContain(anchor);
    expect(problems[0]).toContain(`"- ${anchor}: <why>" to ${REMOVED_FILE}`);
  });

  it('is refused by the check that check:decisions-index runs', () => {
    archive(KEPT, SECTION);

    expect(checkProblems(root, base).join('\n')).toContain('The lost rule holds.');
  });

  it('refuses a deleted section record', () => {
    archive(KEPT, LOST);

    expect(presenceProblems(root, base)).toEqual([
      expect.stringContaining('A record written as a section'),
    ]);
  });

  it('refuses a deleted month file', () => {
    rmSync(join(root, MONTH));

    expect(presenceProblems(root, base)).toHaveLength([KEPT, LOST, SECTION].length);
  });

  it('accepts an entry whose text changed and whose title stayed', () => {
    archive(KEPT, LOST.replace('It goes.', 'It goes away.'), SECTION);

    expect(presenceProblems(root, base)).toEqual([]);
  });

  it('accepts an entry that moved to another month file', () => {
    archive(KEPT, SECTION);
    write(NEXT_MONTH, withAnchors(`# Decisions 2027-01\n\n${LOST}\n`));

    expect(presenceProblems(root, base)).toEqual([]);
  });

  it('refuses the loss of one of two entries that share a title', () => {
    const twin = LOST.replace('It goes.', 'It goes twice.');
    archive(KEPT, LOST, twin, SECTION);
    commit('two entries, one title');
    const withTwins = git(root, 'rev-parse', 'HEAD');
    archive(KEPT, LOST, SECTION);

    expect(presenceProblems(root, withTwins)).toHaveLength(1);
  });

  it('accepts a new title only with the line that declares the old record', () => {
    const anchor = lostAnchor();
    archive(KEPT, LOST.replace('lost rule', 'renamed rule'), SECTION);
    expect(presenceProblems(root, base)).toHaveLength(1);

    write(REMOVED_FILE, `# Removed on purpose\n\n- ${anchor}: the title said the wrong thing\n`);

    expect(presenceProblems(root, base)).toEqual([]);
  });

  it('refuses a declaration that gives no reason', () => {
    archive(KEPT, SECTION);
    write(REMOVED_FILE, `- ${lostAnchor()}:\n`);

    expect(presenceProblems(root, base).join('\n')).toContain(`${REMOVED_FILE}:1:`);
    expect(presenceProblems(root, base).join('\n')).toContain('The lost rule holds.');
  });

  it('compares with origin/main when the push names no base commit', () => {
    git(root, 'update-ref', 'refs/remotes/origin/main', base);
    archive(KEPT, SECTION);
    commit('drop an entry');

    expect(presenceProblems(root, NO_ORIGIN)).toHaveLength(1);
    expect(presenceProblems(root, '')).toHaveLength(1);
    expect(presenceProblems(root, undefined)).toHaveLength(1);
  });

  it('compares with every commit of the history when the previous commit of a push is gone', () => {
    archive(KEPT, SECTION);
    commit('drop an entry');
    write('docs/adr/.later', '');
    commit('a later commit that changes no decision');
    const warnings: string[] = [];

    const problems = presenceProblems(root, REWRITTEN, (line) => warnings.push(line));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('The lost rule holds.');
    expect(problems[0]).toContain(base.slice(0, SHORT_COMMIT_LENGTH));
    expect(warnings.join('\n')).toContain(
      `${REWRITTEN} is not a commit of this clone, so every commit that changed a decision is compared`,
    );
  });

  it('passes a rewritten push when no commit of the history holds a lost decision', () => {
    write('docs/adr/.later', '');
    commit('a later commit that changes no decision');

    expect(presenceProblems(root, REWRITTEN, () => undefined)).toEqual([]);
  });

  it('compares a side branch whose decisions a merge threw away', () => {
    git(root, 'checkout', '-q', '-b', 'side');
    archive(
      KEPT,
      LOST,
      SECTION,
      '- **2026-12-05** · **The side rule holds.** Added. Delete it to undo.',
    );
    commit('a decision on the side');
    git(root, 'checkout', '-q', 'main');
    git(root, ...IDENTITY, 'merge', '-q', '-s', 'ours', '-m', 'drop its content', 'side');

    expect(presenceProblems(root, REWRITTEN, () => undefined).join('\n')).toContain(
      'The side rule holds.',
    );
  });

  it('refuses to pass when the base cannot be read', () => {
    expect(() => presenceProblems(root, 'no-such-commit')).toThrow(BASE_VARIABLE);
  });

  it('refuses the loss in a shallow clone that holds the base', () => {
    archive(KEPT, SECTION);
    commit('drop an entry');
    const clone = join(workspace, 'deep-enough');
    git(workspace, 'clone', '-q', '--depth', '2', pathToFileURL(root).href, clone);

    expect(git(clone, 'rev-parse', '--is-shallow-repository')).toBe('true');
    expect(presenceProblems(clone, base)).toHaveLength(1);
  });

  it('fails loudly, and never passes, in a shallow clone that lacks the base', () => {
    archive(KEPT, SECTION);
    commit('drop an entry');
    const clone = join(workspace, 'too-shallow');
    git(workspace, 'clone', '-q', '--depth', '1', pathToFileURL(root).href, clone);

    expect(() => presenceProblems(clone, base)).toThrow('unshallow');
  });
});

describe('the command check:decisions-index runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  function commitWithIndex(message: string): void {
    const written = runLine(scriptLine('decisions:index'), { cwd: root });
    expect(written.status, written.output).toBe(0);
    commit(message);
  }

  const check = () =>
    runGate('check:decisions-index', { cwd: root, env: { [BASE_VARIABLE]: base } });

  beforeEach(() => {
    commitWithIndex('base with its index');
    base = git(root, 'rev-parse', 'HEAD');
  });

  it('exits 0 while every decision of the base is still there', () => {
    const { status, output } = check();

    expect(status, output).toBe(0);
  });

  it('exits 1 and names a decision that a commit dropped', () => {
    archive(KEPT, SECTION);
    commitWithIndex('drop an entry');

    const { status, output } = check();

    expect(output).toContain('the decision "The lost rule holds."');
    expect(status).toBe(1);
  });
});

describe('the continuous integration step', () => {
  it('hands the check the base commit of the pull request or of the push', () => {
    const workflow = readFileSync(
      join(import.meta.dirname, '../../.github/workflows/ci.yml'),
      'utf8',
    );

    expect(workflow).toContain(
      `${BASE_VARIABLE}: \${{ github.event.pull_request.base.sha || github.event.before }}\n        run: pnpm check:decisions-index\n`,
    );
  });
});
