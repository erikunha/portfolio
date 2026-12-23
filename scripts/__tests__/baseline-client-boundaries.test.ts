import { describe, expect, it } from 'vitest';
import {
  hasDirective,
  hasServerOnlyImport,
  inventoryLines,
  renderClientBoundaries,
} from '../baseline/client-boundaries';

describe('hasDirective', () => {
  it('finds the directive as the first statement, in either quote', () => {
    expect(hasDirective("'use client';\nexport const a = 1;", 'use client')).toBe(true);
    expect(hasDirective('"use client"\nexport const a = 1;', 'use client')).toBe(true);
  });

  it('finds it after comments, blank lines and a byte order mark', () => {
    const source = '﻿// header\n/* block\n comment */\n\n"use client";\nimport x from "x";';
    expect(hasDirective(source, 'use client')).toBe(true);
  });

  it('finds it after another directive in the prologue', () => {
    expect(hasDirective("'use strict';\n'use client';\nconst a = 1;", 'use client')).toBe(true);
  });

  it('does not find it once code has started', () => {
    expect(hasDirective("import x from 'x';\n'use client';", 'use client')).toBe(false);
  });

  it('does not find it inside a string, a template or a longer literal', () => {
    expect(hasDirective("const a = 'use client';", 'use client')).toBe(false);
    expect(hasDirective("'use client mode';", 'use client')).toBe(false);
    expect(hasDirective('`use client`;', 'use client')).toBe(false);
  });

  it('does not take a string expression for a directive', () => {
    expect(hasDirective("'use client'.length;", 'use client')).toBe(false);
    expect(hasDirective("'use client' + suffix;", 'use client')).toBe(false);
  });

  it('tells the client directive from the server one', () => {
    expect(hasDirective("'use server';\nexport async function a() {}", 'use client')).toBe(false);
    expect(hasDirective("'use server';\nexport async function a() {}", 'use server')).toBe(true);
  });

  it('is false for an empty file and for a file that is only comments', () => {
    expect(hasDirective('', 'use client')).toBe(false);
    expect(hasDirective('// nothing here', 'use client')).toBe(false);
  });
});

describe('hasServerOnlyImport', () => {
  it('detects the side-effect import in either quote', () => {
    expect(hasServerOnlyImport("import 'server-only';\nexport const a = 1;")).toBe(true);
    expect(hasServerOnlyImport('import "server-only"\n')).toBe(true);
  });

  it('ignores a mention that is not an import statement', () => {
    expect(hasServerOnlyImport("const note = 'server-only';")).toBe(false);
    expect(hasServerOnlyImport('')).toBe(false);
  });
});

describe('renderClientBoundaries', () => {
  const paths = [
    'components/client/Shell/Shell.client.tsx',
    'app/error.tsx',
    'components/client/Contact/Form.client.tsx',
  ];

  it('lists every client file once, sorted, with the total', () => {
    const doc = renderClientBoundaries(paths);
    const listed = doc.split('\n').filter((line) => line.startsWith('- `'));
    expect(listed).toEqual([
      '- `app/error.tsx`',
      '- `components/client/Contact/Form.client.tsx`',
      '- `components/client/Shell/Shell.client.tsx`',
    ]);
    expect(doc).toContain('Client files: 3');
  });

  it('is the same text whatever order the paths arrive in', () => {
    expect(renderClientBoundaries(paths)).toBe(renderClientBoundaries([...paths].reverse()));
  });

  it('names the command that regenerates it and ends with a line break', () => {
    const doc = renderClientBoundaries(paths);
    expect(doc).toMatch(/^# Client boundaries\n/);
    expect(doc).toContain('pnpm baseline:docs');
    expect(doc.endsWith('\n')).toBe(true);
  });

  it('counts files per top-level directory', () => {
    const doc = renderClientBoundaries(paths);
    expect(doc).toContain('| `app` | 1 |');
    expect(doc).toContain('| `components` | 2 |');
  });
});

describe('inventoryLines', () => {
  it('writes one sorted line per file with its content hash', () => {
    const text = inventoryLines([
      { path: 'b.tsx', sha256: 'bbb' },
      { path: 'a.tsx', sha256: 'aaa' },
    ]);
    expect(text).toBe('a.tsx\taaa\nb.tsx\tbbb\n');
  });

  it('is empty text for an empty list', () => {
    expect(inventoryLines([])).toBe('');
  });
});
