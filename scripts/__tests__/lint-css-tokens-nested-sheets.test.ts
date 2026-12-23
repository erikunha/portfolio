import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listScannedCss, readThemeSheets, scanRepo } from '../gates/lint-css-tokens';

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'css-tokens-nested-'));
  roots.push(root);
  const all = { 'app/css/home.css': '', 'app/css/theme.css': '@theme { }\n', ...files };
  for (const [rel, source] of Object.entries(all)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), source);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const NESTED = 'features/x/ui/deep/x.css';
const ENTRY = '@import "./css/theme.css";\n@import "../features/x/ui/deep/x.css";\n';

describe('lint-css-tokens scans a stylesheet wherever the entries import it', () => {
  it('flags a raw px length, a raw color, a literal z-index and a raw focus ring in a nested sheet', () => {
    const root = repo({
      'app/globals.css': ENTRY,
      [NESTED]:
        '.x { width: 9px; color: #fff; z-index: 7; }\n.x:focus-visible { outline: 2px solid red; }\n',
    });
    const scan = scanRepo(root, listScannedCss(root));
    expect(scan.cssPx.map((hit) => hit.file)).toContain(NESTED);
    expect(scan.colors.map((hit) => hit.file)).toContain(NESTED);
    expect(scan.zIndex.map((hit) => hit.file)).toContain(NESTED);
    expect(scan.focus.map((hit) => hit.file)).toContain(NESTED);
  });

  it('flags a utility-class collision in a nested sheet', () => {
    const root = repo({
      'app/css/theme.css': '@theme { --spacing-fader: 1rem; }\n',
      'app/globals.css': ENTRY,
      [NESTED]: '.mx-fader { width: 5rem; }\n',
    });
    const scan = scanRepo(root, listScannedCss(root));
    expect(scan.collisions.map((hit) => hit.file)).toContain(NESTED);
  });

  it('reads an @theme token a nested sheet defines, so it counts as defined', () => {
    const root = repo({
      'app/globals.css': ENTRY,
      [NESTED]: '@theme { --color-nested: red; }\n',
    });
    expect(readThemeSheets(root)).toContain('--color-nested');
  });

  it('scans a sheet once when app/css and the import graph both name it', () => {
    const root = repo({
      'app/globals.css': '@import "./css/theme.css";\n@import "./css/a.css";\n',
      'app/css/a.css': '.a { width: 9px; }\n',
    });
    const scan = scanRepo(root, listScannedCss(root));
    expect(scan.cssPx.filter((hit) => hit.file === 'app/css/a.css')).toHaveLength(1);
  });
});
