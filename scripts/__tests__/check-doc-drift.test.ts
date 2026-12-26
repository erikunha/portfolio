import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const SCRIPT = join(process.cwd(), 'scripts/gates/check-doc-drift.ts');

const START = '<!-- doc-drift:start -->';
const END = '<!-- doc-drift:end -->';

function doc(lines: string[], { startMarker = START, endMarker = END } = {}): string {
  return [
    '# Architecture',
    'Some prose.',
    startMarker,
    '```',
    ...lines,
    '```',
    endMarker,
    'Trailing prose.',
  ].join('\n');
}

function runOn(markdown: string, files: string[] = []): { code: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), 'docdrift-'));
  for (const f of files) {
    if (f.endsWith('/')) {
      mkdirSync(join(dir, f), { recursive: true });
    } else {
      const full = join(dir, f);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, '');
    }
  }
  const mdPath = join(dir, 'ARCHITECTURE.md');
  writeFileSync(mdPath, markdown);
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', SCRIPT, mdPath], {
      encoding: 'utf8',
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

describe('check-doc-drift', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes when every referenced path exists', () => {
    const r = runOn(doc(['app/page.tsx', 'lib/env.ts', 'content/']), [
      'app/page.tsx',
      'lib/env.ts',
      'content/',
    ]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/0 stale|0 drift/i);
  });

  it('fails and names a stale path that no longer exists', () => {
    const r = runOn(doc(['app/page.tsx', 'components/ghost.tsx']), ['app/page.tsx']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('components/ghost.tsx');
  });

  it('ignores tokens that appear only in a # comment annotation', () => {
    const r = runOn(doc(['app/page.tsx  # see components/ghost.tsx for the island']), [
      'app/page.tsx',
    ]);
    expect(r.code).toBe(0);
  });

  it('skips pure-comment lines and blank lines', () => {
    const r = runOn(
      doc(['# --- app ---', '', 'app/page.tsx', '   ', '# --- lib ---', 'lib/env.ts']),
      ['app/page.tsx', 'lib/env.ts'],
    );
    expect(r.code).toBe(0);
  });

  it('normalizes a trailing comma or slash on a token', () => {
    const r = runOn(doc(['lib/server/,', 'app/css/']), ['lib/server/', 'app/css/']);
    expect(r.code).toBe(0);
  });

  it('fails loud when the start marker is absent (never a vacuous pass)', () => {
    const md = ['# Architecture', '```', 'app/ghost.tsx', '```', END].join('\n');
    const r = runOn(md, []);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/marker/i);
  });

  it('fails loud when the end marker is absent', () => {
    const md = [START, '```', 'app/page.tsx', '```'].join('\n');
    const r = runOn(md, ['app/page.tsx']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/marker/i);
  });

  it('ignores the ``` fence lines inside the marked region', () => {
    const r = runOn(doc(['app/page.tsx']), ['app/page.tsx']);
    expect(r.code).toBe(0);
  });

  it('the live ARCHITECTURE.md references only paths that exist', () => {
    let code = 0;
    let out = '';
    try {
      out = execFileSync(process.execPath, ['--import', 'tsx', SCRIPT], {
        encoding: 'utf8',
        cwd: process.cwd(),
      });
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      code = err.status;
      out = `${err.stdout}${err.stderr}`;
    }
    expect(code, out).toBe(0);
  });
});

describe('the command the doc drift gate runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  function gate({ entry = 'scripts/', command = 'build', cited = 'scripts/present.ts' } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'docdrift-gate-'));
    mkdirSync(join(dir, 'scripts'));
    writeFileSync(join(dir, 'scripts/present.ts'), '');
    writeFileSync(join(dir, 'ARCHITECTURE.md'), doc([entry]));
    writeFileSync(join(dir, 'README.md'), `Run \`pnpm ${command}\` on \`${cited}\`.\n`);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { build: 'x' } }));
    execFileSync('git', ['init', '-q'], { cwd: dir, env: inheritedEnvWithIsolatedGit() });
    return runGate('check:doc-drift', { cwd: dir });
  }

  it('exits 0 on documents that match the tree', () => {
    const { status, output } = gate();

    expect(status, output).toBe(0);
  });

  it.each([
    ['a tree entry that is not on disk', { entry: 'gone/' }, 'gone'],
    ['a command that package.json does not have', { command: 'nosuch' }, 'pnpm nosuch'],
    ['a cited path that does not exist', { cited: 'scripts/gone.ts' }, 'scripts/gone.ts'],
  ])('exits 1 on %s', (_drift, seed, named) => {
    const { status, output } = gate(seed);

    expect(status).toBe(1);
    expect(output).toContain(named);
  });
});
