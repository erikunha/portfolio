import { readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

const ALIAS_PREFIX = '@/';
const RELATIVE_PREFIX = /^\.{1,2}(?:\/|$)/;
const BARE_DIRECTORY = /^\.{1,2}$/;
const OUTSIDE_ROOT = /^\.\.(?:\/|$)/;
const BEFORE_SPECIFIER = [
  String.raw`\s`,
  '[()!]',
  String.raw`<[\w.\s]*>`,
  String.raw`\/\*(?:[^*]|\*(?!\/))*\*\/`,
  String.raw`\/\/[^\n]*\n`,
  String.raw`(?:as|satisfies)\s+[\w.]+`,
].join('|');
const IMPORT_SPECIFIER = new RegExp(
  `(?:from|import|require)(?:${BEFORE_SPECIFIER})*(['"\x60])((?:@\\/|\\.{1,2}\\/)[^'"\x60]+)\\1`,
  'g',
);
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const INDEX_FILES = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs'];
const RESOLVE_SUFFIXES = [...EXTENSIONS, ...INDEX_FILES];
const COMPILED_FROM: Readonly<Record<string, readonly string[]>> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

const toPosix = (path: string): string => path.split(sep).join(posix.sep);

function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

type FileCheck = (path: string) => boolean;

function rememberingFileCheck(): FileCheck {
  const known = new Map<string, boolean>();
  return (path) => {
    let found = known.get(path);
    if (found === undefined) {
      found = isFile(path);
      known.set(path, found);
    }
    return found;
  };
}

function namedPath(specifier: string, importer: string, root: string): string | null {
  if (specifier.startsWith(ALIAS_PREFIX))
    return resolve(root, `./${specifier.slice(ALIAS_PREFIX.length)}`);
  if (!RELATIVE_PREFIX.test(specifier)) return null;
  const explicit = BARE_DIRECTORY.test(specifier) ? `${specifier}/index` : specifier;
  return resolve(root, dirname(importer), explicit);
}

function candidatesFor(base: string): string[] {
  const extension = posix.extname(base);
  const stem = base.slice(0, base.length - extension.length);
  const sources = (COMPILED_FROM[extension] ?? []).map((source) => `${stem}${source}`);
  return [base, ...sources, ...RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`)];
}

export function resolveSpecifier(
  specifier: string,
  importer: string,
  root: string,
  isFileAt: FileCheck = isFile,
): string | null {
  const named = namedPath(specifier, importer, root);
  if (named === null) return null;
  const base = toPosix(relative(root, named));
  if (OUTSIDE_ROOT.test(base)) return null;
  return candidatesFor(base).find((candidate) => isFileAt(join(root, candidate))) ?? null;
}

export function importClosure(roots: readonly string[], root: string): string[] {
  const seen = new Set<string>();
  const stack = roots.map(toPosix);
  const isFileAt = rememberingFileCheck();
  for (const entry of stack) {
    if (!isFileAt(join(root, entry))) {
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
      const resolved = resolveSpecifier(match[2] ?? '', file, root, isFileAt);
      if (resolved !== null) stack.push(resolved);
    }
  }
  return [...seen].sort();
}
