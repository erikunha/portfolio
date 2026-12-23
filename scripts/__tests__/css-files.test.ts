import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findUnimportedStylesheets } from '@/__tests__/helpers/unimported-stylesheets';
import { importsOf, listStylesheets, STYLESHEET_ENTRIES } from '../lib/css-files';

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'css-files-'));
  roots.push(root);
  const all = { 'app/globals.css': '', 'app/css/home.css': '', ...files };
  for (const [rel, source] of Object.entries(all)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), source);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('listStylesheets', () => {
  it('names every entry first-class: app/globals.css and one sheet per route group', () => {
    expect([...STYLESHEET_ENTRIES]).toEqual([
      'app/globals.css',
      'app/css/home.css',
      'app/css/reading.css',
      'app/css/links.css',
      'app/css/design-system.css',
    ]);
    expect(listStylesheets(repo({}))).toEqual(['app/css/home.css', 'app/globals.css']);
  });

  it('finds a sheet imported from any folder, not only app/css', () => {
    const root = repo({
      'app/globals.css': '@import "../features/x/ui/deep/x.css";\n',
      'features/x/ui/deep/x.css': '.x { color: red; }\n',
    });
    expect(listStylesheets(root)).toContain('features/x/ui/deep/x.css');
  });

  it('follows an @import chain through a sheet that is itself outside app/css', () => {
    const root = repo({
      'app/css/home.css': '@import "../../features/a/a.css";\n',
      'features/a/a.css': '@import "./inner/b.css";\n',
      'features/a/inner/b.css': '@import "../../../design-system/components/C/C.css";\n',
      'design-system/components/C/C.css': '.c { color: red; }\n',
    });
    expect(listStylesheets(root)).toEqual([
      'app/css/home.css',
      'app/globals.css',
      'design-system/components/C/C.css',
      'features/a/a.css',
      'features/a/inner/b.css',
    ]);
  });

  it('lists a sheet once when two sheets import it, and survives an import cycle', () => {
    const root = repo({
      'app/globals.css': '@import "./css/a.css";\n@import "./css/b.css";\n',
      'app/css/a.css': '@import "./shared.css";\n',
      'app/css/b.css': '@import "./shared.css";\n@import "./a.css";\n',
      'app/css/shared.css': '@import "./b.css";\n',
    });
    const found = listStylesheets(root);
    expect(found.filter((f) => f === 'app/css/shared.css')).toHaveLength(1);
    expect(found).toHaveLength(5);
  });

  it('ignores an import inside a comment, a bare package import and a layer suffix', () => {
    const root = repo({
      'app/globals.css':
        '/* @import "./css/ghost.css"; */\n@import "tailwindcss";\n@import "./css/real.css" layer(components);\n',
      'app/css/real.css': '.r { color: red; }\n',
    });
    expect(listStylesheets(root)).toEqual([
      'app/css/home.css',
      'app/css/real.css',
      'app/globals.css',
    ]);
  });

  it('does not follow @reference, which ships nothing', () => {
    const root = repo({
      'app/css/home.css': '@reference "../globals.css";\n',
    });
    expect(listStylesheets(root)).toEqual(['app/css/home.css', 'app/globals.css']);
  });

  it('throws on an import that resolves to no file, naming importer and specifier', () => {
    const root = repo({ 'app/globals.css': '@import "./css/gone.css";\n' });
    expect(() => listStylesheets(root)).toThrow(/app\/globals\.css.*\.\/css\/gone\.css/);
  });

  it('throws when an entry is missing, so a repo with no entry never lists nothing', () => {
    const root = mkdtempSync(join(tmpdir(), 'css-files-'));
    roots.push(root);
    expect(() => listStylesheets(root)).toThrow(/app\/globals\.css/);
  });

  it('throws on an import that leaves the repo', () => {
    const root = repo({ 'app/globals.css': '@import "../../outside.css";\n' });
    expect(() => listStylesheets(root)).toThrow(/outside the repo/);
  });
});

describe('importsOf', () => {
  it('returns repo paths in source order', () => {
    const root = repo({
      'app/globals.css': '@import "./css/b.css";\n@import "../features/a/a.css";\n',
      'app/css/b.css': '',
      'features/a/a.css': '',
    });
    expect(importsOf(root, 'app/globals.css')).toEqual(['app/css/b.css', 'features/a/a.css']);
  });
});

describe('findUnimportedStylesheets', () => {
  it('reports a stylesheet that no entry reaches, wherever it lives', () => {
    const root = repo({
      'app/globals.css': '@import "./css/a.css";\n',
      'app/css/a.css': '',
      'app/css/stray.css': '',
      'features/lost/ui/lost.css': '',
      'components/Gone/Gone.css': '',
    });
    expect(findUnimportedStylesheets(root)).toEqual([
      'app/css/stray.css',
      'components/Gone/Gone.css',
      'features/lost/ui/lost.css',
    ]);
  });

  it('reports nothing when every stylesheet is reached', () => {
    const root = repo({
      'app/globals.css': '@import "../features/a/a.css";\n',
      'features/a/a.css': '',
    });
    expect(findUnimportedStylesheets(root)).toEqual([]);
  });
});
