import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

const ALIAS_PREFIX = '@/';
const RELATIVE_PREFIX = /^\.{1,2}(?:\/|$)/;
const BARE_DIRECTORY = /^\.{1,2}$/;
const OUTSIDE_ROOT = /^\.\.(?:\/|$)/;
const IMPORT_SPECIFIER = /(?:from|import|require)\s*\(?\s*(['"`])((?:@\/|\.{1,2}\/)[^'"`]+)\1/g;
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

const toPosix = (path: string): string => path.split(sep).join(posix.sep);

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function namedPath(specifier: string, importer: string, root: string): string | null {
  if (specifier.startsWith(ALIAS_PREFIX))
    return resolve(root, `./${specifier.slice(ALIAS_PREFIX.length)}`);
  if (!RELATIVE_PREFIX.test(specifier)) return null;
  const explicit = BARE_DIRECTORY.test(specifier) ? `${specifier}/index` : specifier;
  return resolve(root, dirname(importer), explicit);
}

export function resolveSpecifier(specifier: string, importer: string, root: string): string | null {
  const named = namedPath(specifier, importer, root);
  if (named === null) return null;
  const base = toPosix(relative(root, named));
  if (OUTSIDE_ROOT.test(base)) return null;
  const found = RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find((candidate) =>
    isFile(join(root, candidate)),
  );
  return found ?? null;
}

export function importClosure(roots: readonly string[], root: string): string[] {
  const seen = new Set<string>();
  const stack = roots.map(toPosix);
  for (const entry of stack) {
    if (!isFile(join(root, entry))) {
      throw new Error(`import closure root does not exist: ${entry}`);
    }
  }
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!SOURCE_FILE.test(file)) continue;
    const source = readFileSync(join(root, file), 'utf8');
    for (const match of source.matchAll(IMPORT_SPECIFIER)) {
      const resolved = resolveSpecifier(match[2] ?? '', file, root);
      if (resolved !== null) stack.push(resolved);
    }
  }
  return [...seen].sort();
}
