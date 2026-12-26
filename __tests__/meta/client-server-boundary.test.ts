import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hasDirective, USE_CLIENT } from '@/scripts/baseline/client-boundaries';
import { resolveSpecifier } from '@/scripts/lib/import-closure';
import { importedSpecifiers } from '@/scripts/lib/imported-specifiers';
import { listFiles } from '@/scripts/lib/walk';

const SHIPPED_ROOTS = ['app', 'components', 'content', 'design-system', 'features', 'lib'];
const SKIP_DIRS: ReadonlySet<string> = new Set(['node_modules', '__tests__', 'testing']);
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const NOT_SHIPPED = /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/;
const SERVER_SEGMENT = 'server';
const CHAIN_SEPARATOR = ' -> ';

function readSource(root: string, file: string): string {
  // behavioral-test-allow: the import graph of the sources is the input under test
  return readFileSync(path.join(root, file), 'utf8');
}

function shippedSources(root: string): string[] {
  return SHIPPED_ROOTS.filter((dir) => existsSync(path.join(root, dir))).flatMap((dir) =>
    listFiles(path.join(root, dir), { include: SOURCE_FILE, skipDirs: SKIP_DIRS })
      .map((file) => path.posix.join(dir, file))
      .filter((file) => !NOT_SHIPPED.test(file)),
  );
}

function importsOf(root: string, file: string): string[] {
  return importedSpecifiers(file, readSource(root, file)).flatMap(
    (specifier) => resolveSpecifier(specifier, file, root) ?? [],
  );
}

const inServerFolder = (file: string): boolean =>
  file.split(path.posix.sep).slice(0, -1).includes(SERVER_SEGMENT);

function serverReachedByClient(root: string): { clientRoots: number; chains: string[] } {
  const clients = shippedSources(root).filter((file) =>
    hasDirective(readSource(root, file), USE_CLIENT),
  );
  const chainTo = new Map(clients.map((file) => [file, file]));
  const chains: string[] = [];
  const queue = [...clients];
  for (const file of queue) {
    const chain = chainTo.get(file) as string;
    if (inServerFolder(file)) {
      chains.push(chain);
      continue;
    }
    if (!SOURCE_FILE.test(file)) continue;
    for (const target of importsOf(root, file)) {
      if (chainTo.has(target)) continue;
      chainTo.set(target, `${chain}${CHAIN_SEPARATOR}${target}`);
      queue.push(target);
    }
  }
  return { clientRoots: clients.length, chains: chains.sort() };
}

const seeded: string[] = [];

function seed(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'client-server-'));
  seeded.push(root);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), body);
  }
  return root;
}

afterEach(() => {
  for (const root of seeded.splice(0)) rmSync(root, { recursive: true, force: true });
});

const client = (body: string): string => `'use client';\n${body}\n`;
const SERVER_MODULE = 'export const v = 1;\nexport type T = number;\n';

describe('the client to server scanner', () => {
  it('names the chain from a client file to a server module, direct and through a helper', () => {
    const root = seed({
      'features/a/ui/a.client.ts': client("import { v } from '@/features/a/server/x';"),
      'features/a/ui/b.client.ts': client("import { v } from './helper';"),
      'features/a/ui/helper.ts': "export * from '../server/y';\n",
      'features/a/ui/deep/f.client.ts': client("import { v } from '..';"),
      'features/a/ui/index.ts': "export { v } from '../server/w';\n",
      'features/a/server/w.ts': SERVER_MODULE,
      'features/a/server/x.ts': SERVER_MODULE,
      'features/a/server/y.ts': SERVER_MODULE,
    });

    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(serverReachedByClient(root)).toEqual({
      clientRoots: 3,
      chains: [
        'features/a/ui/a.client.ts -> features/a/server/x.ts',
        'features/a/ui/b.client.ts -> features/a/ui/helper.ts -> features/a/server/y.ts',
        'features/a/ui/deep/f.client.ts -> features/a/ui/index.ts -> features/a/server/w.ts',
      ],
    });
  });

  it('follows type, lazy and namespace re-export edges', () => {
    const root = seed({
      'features/a/ui/c.client.ts': client("import type { T } from '../server/t';"),
      'features/a/ui/d.client.ts': client(
        "export const l = () => import('@/features/a/server/z');",
      ),
      'features/a/ui/e.client.ts': client("export * as ns from '../server/n';"),
      'features/a/server/n.ts': SERVER_MODULE,
      'features/a/server/t.ts': SERVER_MODULE,
      'features/a/server/z.ts': SERVER_MODULE,
    });

    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(serverReachedByClient(root).chains).toEqual([
      'features/a/ui/c.client.ts -> features/a/server/t.ts',
      'features/a/ui/d.client.ts -> features/a/server/z.ts',
      'features/a/ui/e.client.ts -> features/a/server/n.ts',
    ]);
  });

  it('follows a lazy import written after a backtick in JSX text or in a regex', () => {
    const root = seed({
      'features/a/ui/g.client.tsx': client(
        "export const A = () => <p>press ` to open</p>;\nexport const l = () => import('../server/g');",
      ),
      'features/a/ui/h.client.ts': client(
        "export const tick = /`/g;\nexport const l = () => import('../server/h');",
      ),
      'features/a/server/g.ts': SERVER_MODULE,
      'features/a/server/h.ts': SERVER_MODULE,
    });

    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(serverReachedByClient(root).chains).toEqual([
      'features/a/ui/g.client.tsx -> features/a/server/g.ts',
      'features/a/ui/h.client.ts -> features/a/server/h.ts',
    ]);
  });

  it('follows a module script and a .js specifier that names a source', () => {
    const root = seed({
      'features/a/ui/i.client.ts': client("import { v } from './helper.mjs';"),
      'features/a/ui/helper.mjs': "export * from '../server/m';\n",
      'features/a/ui/j.client.js': client("import { v } from '../server/j.js';"),
      'features/a/server/m.ts': SERVER_MODULE,
      'features/a/server/j.ts': SERVER_MODULE,
    });

    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(serverReachedByClient(root).chains).toEqual([
      'features/a/ui/i.client.ts -> features/a/ui/helper.mjs -> features/a/server/m.ts',
      'features/a/ui/j.client.js -> features/a/server/j.ts',
    ]);
  });

  it('ignores a file without the directive', () => {
    const root = seed({
      'features/a/ui/ok.client.ts': client('export const ok = 1;'),
      'features/a/ui/plain.ts': "import { v } from '@/features/a/server/x';\n",
      'features/a/ui/a.test.ts': client("import { v } from '@/features/a/server/x';"),
      'features/a/testing/b.ts': client("import { v } from '@/features/a/server/x';"),
      'features/a/server/x.ts': SERVER_MODULE,
    });

    expect(serverReachedByClient(root)).toEqual({ clientRoots: 1, chains: [] });
  });
});

describe('the client to server boundary', () => {
  it('reaches no server module from any use client file', () => {
    const { clientRoots, chains } = serverReachedByClient(process.cwd());

    expect(clientRoots).toBeGreaterThan(0);
    expect(
      chains,
      'a client file reaches server code: move what both sides need to model/ or wire/',
    ).toEqual([]);
  });
});
