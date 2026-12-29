import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const repositories: string[] = [];

const tree = (path: string) =>
  `<!-- doc-drift:start -->\n\`\`\`\n${path}\n\`\`\`\n<!-- doc-drift:end -->\n`;

const SOUND = {
  'package.json': JSON.stringify({ scripts: { test: 'x' } }),
  'lib/env.ts': '',
  'ARCHITECTURE.md': tree('lib/env.ts'),
  'AGENTS.md': 'Run `pnpm test`, then read `lib/env.ts`.\n',
};

function run(changed: Record<string, string>): { code: number | null; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'docgates-'));
  repositories.push(root);
  execFileSync('git', ['init', '--quiet'], { cwd: root, env: inheritedEnvWithIsolatedGit() });
  for (const [path, content] of Object.entries({ ...SOUND, ...changed })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const result = runGate('check:doc-drift', { cwd: root });
  return { code: result.status, out: result.output };
}

afterEach(() => vi.unstubAllEnvs());

afterAll(() => {
  for (const root of repositories) rmSync(root, { recursive: true, force: true });
});

describe('pnpm check:doc-drift', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('checks a sound repository without writing to an inherited GIT_DIR', () => {
    const inherited = mkdtempSync(join(tmpdir(), 'docgates-inherited-'));
    repositories.push(inherited);
    vi.stubEnv('GIT_DIR', inherited);
    const result = run({});
    expect(readdirSync(inherited)).toEqual([]);
    expect(result.out).toMatch(/1 paths checked, 0 stale/);
    expect(result.out).toMatch(/1 pnpm commands checked, 0 stale/);
    expect(result.out).toMatch(/\d+ paths checked, 0 missing/);
    expect(result.code).toBe(0);
  });

  it.each([
    [
      'a stale path in the directory tree',
      { 'ARCHITECTURE.md': tree('lib/ghost.ts') },
      'lib/ghost.ts',
    ],
    ['a command that is no script', { 'AGENTS.md': 'Run `pnpm ci:ghost`.\n' }, 'pnpm ci:ghost'],
    [
      'a cited path that is missing',
      { 'AGENTS.md': 'Read `lib/ghost.ts`.\n' },
      'AGENTS.md:1: lib/ghost.ts',
    ],
  ])('fails on %s', (_name, changed, named) => {
    const result = run(changed);
    expect(result.out).toContain(named);
    expect(result.code).toBe(1);
  });
});
