import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-doc-scripts.ts');

function runOn(files: Record<string, string>): { code: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), 'docscripts-'));
  const all = {
    'package.json': JSON.stringify({ scripts: { 'ci:full': 'x', test: 'x' } }),
    ...files,
  };
  for (const [name, body] of Object.entries(all)) {
    const full = join(dir, name);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, body);
  }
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

describe('check-doc-scripts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes when every named command is a script or a pnpm builtin', () => {
    const r = runOn({
      'AGENTS.md': 'Run `pnpm ci:full` and `pnpm test`, then `pnpm add zod`.\n',
    });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/3 pnpm commands checked, 0 stale/);
  });

  it('fails on a removed script named in inline code', () => {
    const r = runOn({ 'AGENTS.md': 'Run `pnpm ci:predict --linux` first.\n' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('AGENTS.md: pnpm ci:predict');
  });

  it('fails on a removed script at the start of a code line, in docs/', () => {
    const r = runOn({ 'docs/a.md': '```bash\npnpm run ci:predict\n```\n' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('docs/a.md: pnpm ci:predict');
  });

  it('ignores DECISIONS.md, which records removed commands as history', () => {
    const r = runOn({ 'DECISIONS.md': '`pnpm ci:predict` was replaced.\n' });
    expect(r.code).toBe(0);
  });

  it('ignores the monthly decision archives, which record removed commands as history', () => {
    const r = runOn({ 'docs/decisions/2026-11.md': '`pnpm ci:predict` was replaced.\n' });
    expect(r.code).toBe(0);
  });

  it('ignores prose that is not a command', () => {
    const r = runOn({ 'README.md': 'We use pnpm only for installs and pnpm also works.\n' });
    expect(r.code).toBe(0);
  });

  it('lets an immutable record name a retired command', () => {
    const r = runOn({ 'docs/adr/0001-a.md': 'Guarded by `pnpm baseline:compare`.\n' });
    expect(r.code).toBe(0);
  });

  it('fails on a retired command outside the records', () => {
    const r = runOn({ 'docs/a.md': 'Guarded by `pnpm baseline:compare`.\n' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('docs/a.md: pnpm baseline:compare');
  });

  it('still fails on an unknown command inside a record', () => {
    const r = runOn({ 'docs/adr/0001-a.md': 'Run `pnpm ci:predict` first.\n' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('docs/adr/0001-a.md: pnpm ci:predict');
  });
});
