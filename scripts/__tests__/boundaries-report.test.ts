import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { boundaryCounts, boundaryEdges, renderEdges } from '../boundaries/report';

let root = '';

function write(file: string, body: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'boundaries-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the boundary report', () => {
  it('names each edge that breaks the target layout, by rule', () => {
    write('lib/up.ts', "import { b } from '@/components/b';\nexport const a = b;\n");
    write('lib/ok.ts', "import { c } from '@/content/c';\nexport const ok = c;\n");
    write('content/c.ts', 'export const c = 1;\n');
    write('components/b.ts', "import '../app/page';\nexport const b = 1;\n");
    write('app/page.ts', "import { b } from '@/components/b';\nexport default b;\n");
    write(
      'features/ask/ui/panel.tsx',
      "import { e } from '@/features/contact/model/e';\nexport const p = e;\n",
    );
    write(
      'features/contact/model/e.ts',
      "import { useState } from 'react';\nexport const e = useState;\n",
    );
    write(
      'features/contact/server/send.ts',
      "import { streamText } from 'ai';\nexport const s = streamText;\n",
    );
    write(
      'features/ask/server/stream.ts',
      "import { streamText } from 'ai';\nexport const s = streamText;\n",
    );
    write('lib/up.test.ts', "import { b } from '@/components/b';\nexport const t = b;\n");

    expect(boundaryEdges(root)).toEqual([
      { rule: 'components-up', from: 'components/b.ts', to: 'app/page.ts' },
      {
        rule: 'cross-feature',
        from: 'features/ask/ui/panel.tsx',
        to: 'features/contact/model/e.ts',
      },
      { rule: 'server-react', from: 'features/contact/model/e.ts', to: 'react' },
      { rule: 'ai-seam', from: 'features/contact/server/send.ts', to: 'ai' },
      { rule: 'kernel-up', from: 'lib/up.ts', to: 'components/b.ts' },
    ]);
  });

  it.each(["export * as ui from '@/components/b';", "export type * as ui from '@/components/b';"])(
    'names the edge of a namespace re-export: %s',
    (source) => {
      write('components/b.ts', 'export const b = 1;\n');
      write('lib/up.ts', `${source}\n`);

      expect(boundaryEdges(root)).toEqual([
        { rule: 'kernel-up', from: 'lib/up.ts', to: 'components/b.ts' },
      ]);
    },
  );

  it.each(['lib/a.mjs', 'lib/a.js', 'lib/a.cjs', 'lib/a.jsx'])(
    'reads the shipped module script %s',
    (file) => {
      write('components/b.ts', 'export const b = 1;\n');
      write(file, "import '../components/b.js';\n");

      expect(boundaryEdges(root)).toEqual([
        { rule: 'kernel-up', from: file, to: 'components/b.ts' },
      ]);
    },
  );

  it('leaves a test written as a module script out', () => {
    write('components/b.ts', 'export const b = 1;\n');
    write('lib/a.test.mjs', "import '../components/b';\n");

    expect(boundaryEdges(root)).toEqual([]);
  });

  it('names a feature that imports app', () => {
    write('app/_lib/a.ts', 'export const a = 1;\n');
    write('features/one/c.ts', "import { a } from '@/app/_lib/a';\nexport const c = a;\n");

    expect(boundaryEdges(root)).toEqual([
      { rule: 'features-up', from: 'features/one/c.ts', to: 'app/_lib/a.ts' },
    ]);
  });

  it.each(['@/components/../app/_lib/a', '@//app/_lib/a'])(
    'names the edge of an alias path written as %s',
    (specifier) => {
      write('app/_lib/a.ts', 'export const a = 1;\n');
      write('features/one/c.ts', `import { a } from '${specifier}';\nexport const c = a;\n`);

      expect(boundaryEdges(root)).toEqual([
        { rule: 'features-up', from: 'features/one/c.ts', to: 'app/_lib/a.ts' },
      ]);
    },
  );

  it.each([
    ['a backtick in JSX text', 'export const A = () => <p>press ` to open</p>;'],
    ['a backtick in a regex', 'export const tick = /`/g;'],
    ['a quote in JSX text', "export const A = () => <p>don't stop</p>;"],
  ])('names a lazy import that follows %s', (_case, before) => {
    write('app/_lib/a.ts', 'export const a = 1;\n');
    write('features/one/c.tsx', `${before}\nexport const load = () => import('@/app/_lib/a');\n`);

    expect(boundaryEdges(root)).toEqual([
      { rule: 'features-up', from: 'features/one/c.tsx', to: 'app/_lib/a.ts' },
    ]);
  });

  it('names the edge of a module augmentation', () => {
    write('app/_lib/a.ts', 'export interface A {}\n');
    write(
      'features/one/c.ts',
      "export {};\ndeclare module '@/app/_lib/a' {\n  interface A {\n    b: 1;\n  }\n}\n",
    );

    expect(boundaryEdges(root)).toEqual([
      { rule: 'features-up', from: 'features/one/c.ts', to: 'app/_lib/a.ts' },
    ]);
  });

  it('counts every rule, zero included, under the ratchet prefix', () => {
    write('lib/up.ts', "import { b } from '@/components/b';\nexport const a = b;\n");
    write('components/b.ts', 'export const b = 1;\n');

    expect(boundaryCounts(boundaryEdges(root))).toEqual({
      'boundaries/kernel-up': 1,
      'boundaries/components-up': 0,
      'boundaries/features-up': 0,
      'boundaries/cross-feature': 0,
      'boundaries/server-react': 0,
      'boundaries/ai-seam': 0,
    });
  });

  it('lists the edges under their rule with a total', () => {
    expect(renderEdges([{ rule: 'ai-seam', from: 'lib/x.ts', to: 'ai' }])).toBe(
      [
        'kernel-up: 0',
        'components-up: 0',
        'features-up: 0',
        'cross-feature: 0',
        'server-react: 0',
        'ai-seam: 1',
        '  lib/x.ts -> ai',
        'total: 1',
      ].join('\n'),
    );
  });
});
