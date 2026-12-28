import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';

const SCAN_DIRS = ['app', 'components', 'features', 'lib', 'design-system', 'content'];
const SKIP_DIRS = new Set(['node_modules', '.next', '.git', '__tests__', 'testing']);
const SOURCE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /\.(test|spec|e2e)\.(ts|tsx)$/;
const FORBIDDEN_FILES = new Set(['content/schemas.ts', 'content/perf-receipts.ts']);
const ZOD_SPECIFIER = /^zod(\/|$)/;
const SITE_WIDE_COPY_FILES = new Set(['content/nav.ts', 'content/section-registry.ts']);
const SERVER_NAV_TABLE = 'app/(en)/design-system/_components/ds-nav.ts';
const ON_ERROR_ROOT = 'app/_composition/RouteErrorPage.client.tsx';
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
const CLIENT_ENTRY_FILES = ['instrumentation-client.ts'];
const USE_CLIENT_WINDOW = 512;
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const CHAIN_SEPARATOR = ' -> ';

function listSources(root: string, dir: string): string[] {
  const absolute = path.join(root, dir);
  if (!existsSync(absolute)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listSources(root, relative));
    else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) found.push(relative);
  }
  return found;
}

function readSource(root: string, file: string): string {
  // behavioral-test-allow: the import graph of the sources is the input under test
  return readFileSync(path.join(root, file), 'utf8');
}

function declaresUseClient(source: string): boolean {
  const head = source
    .slice(0, USE_CLIENT_WINDOW)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, '').trim())
    .filter(Boolean)
    .join('\n');
  return /^["']use client["'];?/.test(head);
}

function isClientPath(file: string): boolean {
  return /\.client\.(ts|tsx)$/.test(file) || /(^|\/)client\//.test(file);
}

interface Edge {
  specifier: string;
  lazy: boolean;
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  const bindings = clause.namedBindings;
  if (clause.name || !bindings || !ts.isNamedImports(bindings)) return false;
  return bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly);
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return false;
  return clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly);
}

function edgeAt(node: ts.Node): Edge | null {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    const typeOnly = ts.isImportDeclaration(node) ? isTypeOnlyImport(node) : isTypeOnlyExport(node);
    const from = node.moduleSpecifier;
    return !typeOnly && from && ts.isStringLiteral(from)
      ? { specifier: from.text, lazy: false }
      : null;
  }
  if (!ts.isCallExpression(node) || node.expression.kind !== ts.SyntaxKind.ImportKeyword) {
    return null;
  }
  const [target] = node.arguments;
  return target && ts.isStringLiteralLike(target) ? { specifier: target.text, lazy: true } : null;
}

function edgesOf(source: string): Edge[] {
  const edges: Edge[] = [];
  const visit = (node: ts.Node): void => {
    const edge = edgeAt(node);
    if (edge) edges.push(edge);
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX),
  );
  return edges;
}

function resolveLocal(root: string, specifier: string, from: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = specifier.slice(2);
  else if (specifier.startsWith('.')) base = path.posix.join(path.posix.dirname(from), specifier);
  else return null;
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = `${base}${suffix}`;
    if (SOURCE_FILE.test(candidate) && existsSync(path.join(root, candidate))) return candidate;
  }
  return null;
}

function clientRoots(root: string): string[] {
  const entries = CLIENT_ENTRY_FILES.filter((file) => existsSync(path.join(root, file)));
  const roots = new Set<string>(entries);
  for (const file of [...entries, ...SCAN_DIRS.flatMap((dir) => listSources(root, dir))]) {
    const source = readSource(root, file);
    if (isClientPath(file) || declaresUseClient(source)) roots.add(file);
    for (const edge of edgesOf(source)) {
      if (!edge.lazy) continue;
      const target = resolveLocal(root, edge.specifier, file);
      if (target) roots.add(target);
    }
  }
  return [...roots].sort();
}

function importChains(
  root: string,
  entries: readonly string[],
  forbidden: ReadonlySet<string>,
  forbiddenSpecifier?: RegExp,
): string[] {
  const chains: string[] = [];
  for (const entry of entries) {
    const parent = new Map<string, string | null>([[entry, null]]);
    const queue = [entry];
    while (queue.length > 0) {
      const file = queue.shift() as string;
      const trail = (): string => {
        const files: string[] = [];
        for (let at: string | null | undefined = file; at; at = parent.get(at)) files.push(at);
        return files.reverse().join(CHAIN_SEPARATOR);
      };
      if (forbidden.has(file)) {
        chains.push(trail());
        continue;
      }
      for (const edge of edgesOf(readSource(root, file))) {
        if (forbiddenSpecifier?.test(edge.specifier)) {
          chains.push(`${trail()}${CHAIN_SEPARATOR}${edge.specifier}`);
          continue;
        }
        const target = edge.lazy ? null : resolveLocal(root, edge.specifier, file);
        if (target && !parent.has(target)) {
          parent.set(target, file);
          queue.push(target);
        }
      }
    }
  }
  return [...new Set(chains)].sort();
}

function zodChains(root: string, entries: readonly string[]): string[] {
  return importChains(root, entries, FORBIDDEN_FILES, ZOD_SPECIFIER);
}

function siteWideCopyChains(root: string, entries: readonly string[]): string[] {
  const firstLoad = entries.filter((entry) => entry !== ON_ERROR_ROOT);
  return importChains(root, firstLoad, SITE_WIDE_COPY_FILES);
}

function writeFixture(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'closure-'));
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), body);
  }
  return root;
}

describe('client closure scanner', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('names the full chain from a client file to zod through relative and alias imports', () => {
    const root = writeFixture({
      'components/Shell.client.tsx': "import { title } from '@/content/now';\n",
      'content/now.ts': "import { profile } from './profile';\n",
      'content/profile.ts': "import { z } from 'zod';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(zodChains(root, clientRoots(root))).toEqual([
      'components/Shell.client.tsx -> content/now.ts -> content/profile.ts -> zod',
    ]);
  });

  it('follows a lazy import target and treats it as a client root', () => {
    const root = writeFixture({
      'components/Page.tsx': "const Panel = lazy(() => import('./panel/Panel'));\n",
      'components/panel/Panel.tsx': "import schemas from '@/content/schemas';\n",
      'content/schemas.ts': "import { z } from 'zod/v4';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(clientRoots(root)).toEqual(['components/panel/Panel.tsx']);
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(zodChains(root, clientRoots(root))).toEqual([
      'components/panel/Panel.tsx -> content/schemas.ts',
    ]);
  });

  it('names a client file that reaches the registry and skips the on-error page', () => {
    const root = writeFixture({
      'components/Bar.client.tsx': "import { LABEL } from '@/content/nav';\n",
      'app/_composition/RouteErrorPage.client.tsx': "import { LABEL } from '@/content/nav';\n",
      'content/nav.ts': "export const LABEL = 'x';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(siteWideCopyChains(root, clientRoots(root))).toEqual([
      'components/Bar.client.tsx -> content/nav.ts',
    ]);
  });

  it('follows an import written over several lines', () => {
    const root = writeFixture({
      'components/Bar.client.tsx':
        "import {\n  FIRST_LONG_NAME,\n  SECOND_LONG_NAME,\n} from '@/content/nav';\n",
      'content/nav.ts': "export const FIRST_LONG_NAME = 'x';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(siteWideCopyChains(root, clientRoots(root))).toEqual([
      'components/Bar.client.tsx -> content/nav.ts',
    ]);
  });

  it('names an error boundary that imports statically and exempts only the lazy error page', () => {
    const root = writeFixture({
      'app/(en)/error.tsx': "'use client';\nimport { LABEL } from '@/content/nav';\n",
      'app/_composition/RouteError.client.tsx':
        "const Page = lazy(() => import('./RouteErrorPage.client'));\n",
      'app/_composition/RouteErrorPage.client.tsx': "import { LABEL } from '@/content/nav';\n",
      'content/nav.ts': "export const LABEL = 'x';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(siteWideCopyChains(root, clientRoots(root))).toEqual([
      'app/(en)/error.tsx -> content/nav.ts',
    ]);
  });

  it('starts from the client instrumentation file that every route loads', () => {
    const root = writeFixture({
      'instrumentation-client.ts': "import { LABEL } from '@/content/nav';\n",
      'content/nav.ts': "export const LABEL = 'x';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(siteWideCopyChains(root, clientRoots(root))).toEqual([
      'instrumentation-client.ts -> content/nav.ts',
    ]);
  });

  it('reads an import whose braces hold a comment with punctuation and quotes', () => {
    const root = writeFixture({
      'components/Bar.client.tsx':
        "import {\n  // why (y); a = 'b'\n  LABEL,\n} from '@/content/nav';\n",
      'content/nav.ts': "export const LABEL = 'x';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(siteWideCopyChains(root, clientRoots(root))).toEqual([
      'components/Bar.client.tsx -> content/nav.ts',
    ]);
  });

  it('treats lazy targets as roots from the instrumentation file, templates and comments', () => {
    const root = writeFixture({
      'instrumentation-client.ts': "void import('./lib/boot');\n",
      'components/Page.tsx':
        "void import(`./Template`);\nvoid import(/* chunk */ './Commented');\n",
      'lib/boot.ts': "import { LABEL } from '@/content/nav';\n",
      'components/Template.ts': '',
      'components/Commented.ts': '',
      'content/nav.ts': "export const LABEL = 'x';\n",
    });
    // behavioral-test-allow: the scanner walks a seeded temporary tree
    expect(clientRoots(root)).toEqual([
      'components/Commented.ts',
      'components/Template.ts',
      'instrumentation-client.ts',
      'lib/boot.ts',
    ]);
  });

  it('ignores type-only imports and server files', () => {
    const root = writeFixture({
      'components/Box.client.tsx':
        "'use client';\nimport type { T } from '@/content/schemas';\nimport { type U } from '@/content/schemas';\n",
      'content/schemas.ts': "import { z } from 'zod';\n",
      'lib/server.ts': "import { z } from 'zod';\n",
    });
    expect(zodChains(root, clientRoots(root))).toEqual([]);
  });
});

describe('client bundle closure', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('reaches neither zod nor the schema modules from any client file or lazy import', () => {
    const roots = clientRoots('.');
    expect(roots.length).toBeGreaterThan(0);
    expect(
      zodChains('.', roots),
      'a client chunk pulls in zod: keep copy a client file imports in a module with no schema import',
    ).toEqual([]);
  });

  it('keeps the section registry and the navigation labels out of the first load', () => {
    const roots = clientRoots('.');
    expect(roots).toContain(ON_ERROR_ROOT);
    expect(
      siteWideCopyChains('.', roots),
      'a first-load client file pulls in the registry: move the value it needs to a leaf content module',
    ).toEqual([]);
  });

  it('keeps the design system nav table out of every client chunk', () => {
    expect(
      importChains('.', clientRoots('.'), new Set([SERVER_NAV_TABLE])),
      'a client file pulls in the design system nav table: pass it from the layout as a prop',
    ).toEqual([]);
  });
});
