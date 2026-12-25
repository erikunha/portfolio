import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const NOT_FOUND_ENTRIES = [
  'app/(en)/[...missing]/not-found.tsx',
  'app/(pt)/pt/[...missing]/not-found.tsx',
];
const SERVER_ERROR_MODULES = [
  'features/errors/ui/ErrorPages/ErrorPages.client.tsx',
  'app/_composition/RouteErrorPage.client.tsx',
  'features/errors/ui/ErrorPages/GlobalErrorBody.client.tsx',
  'lib/hooks/use-copy-feedback.client.ts',
];
const ERROR_PAGES_MODULE = 'features/errors/ui/ErrorPages/ErrorPages.client.tsx';
const DESIGN_SYSTEM_BARREL = 'design-system/index.ts';
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
const SOURCE_FILE = /\.(ts|tsx)$/;
const VALUE_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)([^'"\n;]*?)\s*from\s*['"]([^'"]+)['"]/g;
const TYPE_ONLY_CLAUSE = /^\{\s*(?:type\s+[^,}]+,?\s*)+\}$/;
const CHAIN_SEPARATOR = ' -> ';
const NOT_FOUND_ROOT = 'features/errors/ui/ErrorPages/NotFoundPage.tsx';

function resolveLocal(specifier: string, from: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = specifier.slice(2);
  else if (specifier.startsWith('.')) base = path.posix.join(path.posix.dirname(from), specifier);
  else return null;
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = `${base}${suffix}`;
    if (SOURCE_FILE.test(candidate) && existsSync(candidate)) return candidate;
  }
  return null;
}

function valueImports(file: string): string[] {
  // behavioral-test-allow: the import graph of the not-found route is the input under test
  const source = readFileSync(file, 'utf8');
  const targets: string[] = [];
  for (const match of source.matchAll(VALUE_IMPORT)) {
    if (TYPE_ONLY_CLAUSE.test((match[1] ?? '').trim())) continue;
    const target = resolveLocal(match[2] ?? '', file);
    if (target) targets.push(target);
  }
  return targets;
}

function chainsTo(entry: string, forbidden: ReadonlySet<string>): string[] {
  const parent = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  const chains: string[] = [];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (forbidden.has(file)) {
      const trail: string[] = [];
      for (let at: string | null | undefined = file; at; at = parent.get(at)) trail.push(at);
      chains.push(trail.reverse().join(CHAIN_SEPARATOR));
      continue;
    }
    for (const target of valueImports(file)) {
      if (parent.has(target)) continue;
      parent.set(target, file);
      queue.push(target);
    }
  }
  return chains;
}

describe('not-found route module graph', () => {
  it('reaches the shared not-found page from every locale', () => {
    for (const entry of NOT_FOUND_ENTRIES) {
      expect(chainsTo(entry, new Set([NOT_FOUND_ROOT]))).not.toEqual([]);
    }
  });

  it('imports none of the server error page code', () => {
    const forbidden = new Set(SERVER_ERROR_MODULES);
    const chains = NOT_FOUND_ENTRIES.flatMap((entry) => chainsTo(entry, forbidden));
    expect(
      chains,
      'a not-found client chunk carries the server error page: import only what the 404 renders',
    ).toEqual([]);
  });
});

describe('server error page module graph', () => {
  it('does not reach the design system barrel', () => {
    expect(
      chainsTo(ERROR_PAGES_MODULE, new Set([DESIGN_SYSTEM_BARREL])),
      'the barrel ships every component with the one used: import the component folder',
    ).toEqual([]);
  });
});
