import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const FIRST = 'app/css/first.css';
const SECOND = 'app/css/second.css';

const SCRIPT = path.resolve('scripts/gates/check-css-ownership.ts');
const LIB_FILES = ['css-files.ts', 'walk.ts'];
const roots: string[] = [];

function run(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), 'css-ownership-dup-'));
  roots.push(root);
  for (const dir of ['scripts/gates', 'scripts/lib', 'app/css']) {
    mkdirSync(path.join(root, dir), { recursive: true });
  }
  symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'));
  const copy = path.join(root, 'scripts/gates/check-css-ownership.ts');
  copyFileSync(SCRIPT, copy);
  for (const lib of LIB_FILES) {
    copyFileSync(path.resolve('scripts/lib', lib), path.join(root, 'scripts/lib', lib));
  }
  for (const [rel, source] of Object.entries(files)) {
    writeFileSync(path.join(root, rel), source);
  }
  const imports = Object.keys(files).map((rel) => `@import "./${path.relative('app', rel)}";`);
  writeFileSync(path.join(root, 'app/globals.css'), `${imports.join('\n')}\n`);
  writeFileSync(path.join(root, 'app/css/home.css'), '');
  return spawnSync('node', [copy], { encoding: 'utf-8' });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('check-css-ownership duplicates', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each([
    ['plain rules', '.a { color: red; }', '.a { margin: 0; }'],
    ['a grouped selector', '.a, .b { color: red; }', '.a { margin: 0; }'],
    ['two cascade layers', '@layer base { .a { color: red; } }', '.a { margin: 0; }'],
    [
      'a media query written inside or outside the rule',
      '@media print { .a { color: red; } }',
      '.a { @media print { margin: 0; } }',
    ],
  ])('fails a selector with two owners: %s', (_name, first, second) => {
    const result = run({ [FIRST]: first, [SECOND]: second });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('1 double-declared selector:');
    expect(result.stderr).toContain(`.a (${FIRST}:1, ${SECOND}:1)`);
  });

  it('fails a selector declared twice ungrouped in one stylesheet', () => {
    const result = run({
      [FIRST]: '@media print {\n.a { color: red; }\n}\n@media print {\n.a { margin: 0; }\n}\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`@media print .a (${FIRST}:2, ${FIRST}:5)`);
  });

  it.each([
    ['a grouped base and its refinement', '.a, .b { color: red; }\n.a { margin: 0; }'],
    ['different at-rule contexts', '.a { color: red; }\n@media print { .a { margin: 0; } }'],
    ['a motion variant', '.a { color: red; }\n.a { @variant motion-off { animation: none; } }'],
    [
      'a forced-colors rule',
      '.a { color: red; }\n@media (forced-colors: active) { .a { margin: 0; } }',
    ],
    ['root token blocks', ':root { --x: 1; }\n:root { --y: 2; }'],
    ['keyframe steps', '@keyframes a { to { opacity: 0; } }\n@keyframes b { to { opacity: 1; } }'],
  ])('passes %s', (_name, source) => {
    const result = run({ [FIRST]: source });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('passes on the repository stylesheets', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf-8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
