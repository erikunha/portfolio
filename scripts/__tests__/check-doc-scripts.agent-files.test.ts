import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-doc-scripts.ts');
const UNKNOWN_COMMAND = 'Run `pnpm ci:predict` first.\n';

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'docscripts-agent-'));
  const all = { 'package.json': JSON.stringify({ scripts: { test: 'x' } }), ...files };
  for (const [name, body] of Object.entries(all)) {
    const full = join(dir, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return dir;
}

function run(dir: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', SCRIPT, dir], {
      encoding: 'utf8',
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

describe('check-doc-scripts on agent files', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each(['.agents/skills/a/SKILL.md', '.claude/rules/a.md'])(
    'fails on an unknown command in %s',
    (file) => {
      const r = run(fixture({ [file]: UNKNOWN_COMMAND }));
      expect(r.code).toBe(1);
      expect(r.out).toContain(`${file}: pnpm ci:predict`);
    },
  );

  it('passes when agent files name only scripts and builtins', () => {
    const r = run(
      fixture({
        '.agents/skills/a/SKILL.md': 'Run `pnpm test`.\n',
        '.claude/rules/a.md': 'Run `pnpm exec tsc`.\n',
      }),
    );
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/2 pnpm commands checked, 0 stale/);
  });

  it('ignores the nested worktrees under .claude, which are other checkouts', () => {
    const r = run(fixture({ '.claude/worktrees/w/AGENTS.md': UNKNOWN_COMMAND }));
    expect(r.code).toBe(0);
  });

  it('does not follow a personal link under .claude', () => {
    const outside = fixture({ 'skill/SKILL.md': UNKNOWN_COMMAND });
    const dir = fixture({ '.claude/settings.json': '{}' });
    mkdirSync(join(dir, '.claude/skills'));
    symlinkSync(join(outside, 'skill'), join(dir, '.claude/skills/mine'));
    symlinkSync(join(outside, 'gone'), join(dir, '.claude/skills/dangling'));
    expect(run(dir).code).toBe(0);
  });
});
