import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const CSS_DIR = 'app/css';
const OWNER = `${CSS_DIR}/components-hero.css`;
const OTHER = `${CSS_DIR}/animations.css`;

const NESTED = 'features/x/ui/deep/x.css';
const NESTED_OWNER = 'features/home/hero/ui/hero.css';

const SCRIPT = path.resolve('scripts/gates/check-css-ownership.ts');
const LIB_FILES = ['css-files.ts', 'walk.ts'];
const NODE_MODULES = path.resolve('node_modules');
const roots: string[] = [];

function tree(files: Record<string, string>, globals?: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'css-ownership-'));
  roots.push(root);
  mkdirSync(path.join(root, 'scripts/gates'), { recursive: true });
  symlinkSync(NODE_MODULES, path.join(root, 'node_modules'));
  copyFileSync(SCRIPT, path.join(root, 'scripts/gates/check-css-ownership.ts'));
  mkdirSync(path.join(root, 'scripts/lib'), { recursive: true });
  for (const lib of LIB_FILES) {
    copyFileSync(path.resolve('scripts/lib', lib), path.join(root, 'scripts/lib', lib));
  }
  mkdirSync(path.join(root, CSS_DIR), { recursive: true });
  const imports: string[] = [];
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), source);
    const specifier = path.relative(path.join(root, 'app'), path.join(root, rel));
    imports.push(`@import "${specifier.startsWith('.') ? specifier : `./${specifier}`}";`);
  }
  writeFileSync(path.join(root, 'app/globals.css'), globals ?? `${imports.join('\n')}\n`);
  writeFileSync(path.join(root, CSS_DIR, 'home.css'), '');
  return root;
}

function run(files: Record<string, string>, globals?: string) {
  const script = path.join(tree(files, globals), 'scripts/gates/check-css-ownership.ts');
  return spawnSync('node', [script], { encoding: 'utf-8' });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('check-css-ownership', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes hero rules in the owner and non-hero rules elsewhere', () => {
    const result = run({
      [OWNER]: '.hero-boot { color: red; }\n',
      [OTHER]: '.footer { color: red; }\n',
    });
    expect(result.status).toBe(0);
  });

  it('fails a hero rule outside the owner and names file and selector', () => {
    const result = run({ [OTHER]: '.a,\n.hero-x   .b { color: red; }\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${OTHER}: .a, .hero-x .b`);
  });

  it('fails a hero rule nested inside a media query', () => {
    const result = run({ [OTHER]: '@media (min-width: 40rem) { .hero-x { color: red; } }\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.hero-x');
  });

  it('allows hero keyframes, vendor-prefixed ones included, outside the owner', () => {
    const result = run({
      [OTHER]:
        '@keyframes hero-blink { from { opacity: 0; } to { opacity: 1; } }\n@-webkit-keyframes hero-blink { 0% { opacity: 0; } }\n',
    });
    expect(result.status).toBe(0);
  });

  it('ignores a hero selector inside a comment', () => {
    const result = run({ [OTHER]: '/* .hero-x { color: red; } */\n.a { color: red; }\n' });
    expect(result.status).toBe(0);
  });

  it('fails a hero rule in a stylesheet outside app/css and names its path', () => {
    const result = run({ [NESTED]: '.hero-x { color: red; }\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${NESTED}: .hero-x`);
  });

  it('passes a hero rule in a hero sheet that lives outside app/css', () => {
    const result = run({
      [NESTED_OWNER]: '.hero-boot { color: red; }\n',
      [NESTED]: '.footer { color: red; }\n',
    });
    expect(result.status).toBe(0);
  });

  it('fails when hero rules are split across two hero sheets', () => {
    const result = run({
      [OWNER]: '.hero-boot { color: red; }\n',
      [NESTED_OWNER]: '.hero-title { color: red; }\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.hero-title');
  });

  it('fails a hero rule that only an @import chain reaches', () => {
    const result = run(
      {
        [OTHER]: '@import "../../features/x/ui/chained.css";\n',
        'features/x/ui/chained.css': '.hero-y { color: red; }\n',
      },
      '@import "./css/animations.css";\n',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('features/x/ui/chained.css: .hero-y');
  });

  it('ignores a hero name in a declaration value', () => {
    const result = run({ [OTHER]: '.a { animation-name: hero-blink; }\n' });
    expect(result.status).toBe(0);
  });
});

describe('the command the CSS ownership gate runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const gate = (files: Record<string, string>) =>
    runGate('check:css-ownership', { cwd: tree(files), inTree: true });

  it('exits 1 on a hero rule outside its owner', () => {
    const { status, output } = gate({ [OTHER]: '.hero-x { color: red; }\n' });

    expect(status).toBe(1);
    expect(output).toContain('.hero-x');
  });

  it('exits 0 on a hero rule in its owner', () => {
    expect(gate({ [OWNER]: '.hero-x { color: red; }\n' }).status).toBe(0);
  });
});
