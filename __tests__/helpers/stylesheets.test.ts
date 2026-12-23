import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readStylesheets } from './stylesheets';

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'stylesheets-'));
  roots.push(root);
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), source);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('readStylesheets', () => {
  it('reads a sheet in a nested folder and one reached through another sheet', () => {
    const root = repo({
      'app/globals.css': '@import "../features/x/ui/deep/x.css";\n',
      'app/css/home.css': '',
      'features/x/ui/deep/x.css': '@import "./y/y.css";\n.x { color: red; }\n',
      'features/x/ui/deep/y/y.css': '.y { color: red; }\n',
    });
    const sheets = readStylesheets(root);
    expect(sheets.map((sheet) => sheet.file)).toEqual([
      'app/css/home.css',
      'app/globals.css',
      'features/x/ui/deep/x.css',
      'features/x/ui/deep/y/y.css',
    ]);
    expect(sheets.find((sheet) => sheet.file.endsWith('y.css'))?.source).toContain('.y {');
  });

  it('strips comments on request', () => {
    const root = repo({
      'app/globals.css': '/* .ghost { } */\n.real { color: red; }\n',
      'app/css/home.css': '',
    });
    const [home, globals] = readStylesheets(root, { stripComments: true });
    expect(home?.source).toBe('');
    expect(globals?.source).not.toContain('ghost');
    expect(globals?.source).toContain('.real');
  });
});
