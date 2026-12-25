import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const SCRIPT = join(process.cwd(), 'scripts/gates/check-doc-paths.ts');

const repositories: string[] = [];

function repository(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'docpaths-'));
  repositories.push(root);
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

function run(files: Record<string, string>): { code: number; out: string } {
  const root = repository(files);
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', SCRIPT, root], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

const present = { 'lib/env.ts': '', 'components/ui/Button.tsx': '' };

afterAll(() => {
  for (const root of repositories) rmSync(root, { recursive: true, force: true });
});

describe('check-doc-paths', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails with the file and line of a cited path that does not exist', () => {
    const result = run({ ...present, 'AGENTS.md': 'Title\n\nRead `lib/ghost.ts`.\n' });
    expect(result.code).toBe(1);
    expect(result.out).toContain('AGENTS.md:3: lib/ghost.ts');
  });

  it('accepts a file, a folder and a path with its extension left out', () => {
    const result = run({
      ...present,
      'AGENTS.md': '`lib/env` `components/ui/Button` `components/ui/` `lib/env.ts`\n',
    });
    expect(result.out).toContain('4 paths checked, 0 missing');
    expect(result.code).toBe(0);
  });

  it('accepts a line or heading suffix and still checks the file', () => {
    const result = run({
      ...present,
      'REVIEW.md': '`lib/env.ts:12` `lib/env.ts:12-20` `lib/env.ts#rule` `lib/ghost.ts:3`\n',
    });
    expect(result.code).toBe(1);
    expect(result.out).toContain('REVIEW.md:1: lib/ghost.ts');
    expect(result.out).not.toContain('lib/env.ts');
  });

  it('checks every path of a span that holds a command', () => {
    const result = run({ ...present, 'STANDARDS.md': '`lib/env.ts lib/ghost.ts`\n' });
    expect(result.code).toBe(1);
    expect(result.out).toContain('lib/ghost.ts');
  });

  it('keeps the parentheses of a route group', () => {
    const result = run({ 'app/(en)/page.tsx': '', 'AGENTS.md': '`app/(en)` `app/(en).`\n' });
    expect(result.out).toContain('2 paths checked, 0 missing');
    expect(result.code).toBe(0);
  });

  it('accepts a path that the repository .gitignore covers, on disk or not', () => {
    const result = run({
      ...present,
      '.gitignore': '*.local.json\n',
      'CLAUDE.md': '`.claude/settings.local.json` `lib/env.ts`\n',
    });
    expect(result.out).toContain('2 paths checked, 0 missing');
    expect(result.code).toBe(0);
  });

  it('does not accept a path that only this clone ignores', () => {
    const result = run({
      ...present,
      '.git/info/exclude': 'lib/ghost.ts\n',
      'AGENTS.md': '`lib/ghost.ts`\n',
    });
    expect(result.code).toBe(1);
    expect(result.out).toContain('AGENTS.md:1: lib/ghost.ts');
  });

  it('skips globs, placeholders, parent segments and fenced blocks', () => {
    const result = run({
      ...present,
      'AGENTS.md': [
        '`lib/env.ts` `lib/**/*.ts` `docs/adr/<n>-x.md` `scripts/{a,b}.ts` `lib/../../etc/passwd`',
        '```',
        '`lib/ghost.ts`',
        '```',
      ].join('\n'),
    });
    expect(result.out).toContain('1 paths checked, 0 missing');
    expect(result.code).toBe(0);
  });

  it('still checks a path under a top folder that was deleted', () => {
    const result = run({ 'AGENTS.md': '`features/ask/server/model.ts`\n' });
    expect(result.code).toBe(1);
    expect(result.out).toContain('features/ask/server/model.ts');
  });

  it('reads the living docs and leaves the records alone', () => {
    const result = run({
      ...present,
      'docs/07-workflows.md': '`lib/ghost-a.ts`\n',
      'docs/handbook/notes.md': '`lib/ghost-b.ts`\n',
      '.claude/rules/rule.md': '`lib/ghost-c.ts`\n',
      '.agents/skills/a/SKILL.md': '`lib/ghost-d.ts`\n',
      'docs/adr/0001-x.md': '`lib/old-a.ts`\n',
      'docs/decisions/2026-01.md': '`lib/old-b.ts`\n',
      'docs/plans/plan.md': '`lib/old-c.ts`\n',
      'docs/policy-test-ledger.md': '`lib/old-d.ts`\n',
    });
    expect(result.code).toBe(1);
    for (const ghost of ['ghost-a', 'ghost-b', 'ghost-c', 'ghost-d'])
      expect(result.out).toContain(ghost);
    expect(result.out).not.toContain('lib/old-');
  });

  it('fails when it checked no path at all', () => {
    const result = run({ 'AGENTS.md': 'No path is cited here.\n' });
    expect(result.code).toBe(1);
    expect(result.out).toContain('0 paths checked');
  });
});
