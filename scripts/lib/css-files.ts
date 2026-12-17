import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { listFiles } from './walk.ts';

export const STYLESHEET_ENTRIES = ['app/globals.css', 'app/css/home.css'] as const;

export const STYLESHEET_ROOTS = ['app', 'features', 'components', 'design-system'] as const;

const SKIPPED_DIRS = new Set(['node_modules', '.next']);
const CSS_FILE = /\.css$/;
const COMMENT = /\/\*[\s\S]*?\*\//g;
const IMPORT = /@import\s+(?:url\(\s*)?["']([^"']+)["']/g;
const RELATIVE_SPECIFIER = /^\.\.?\//;

const toRepoPath = (root: string, absolute: string): string =>
  relative(root, absolute).split(sep).join('/');

export function importsOf(root: string, file: string): string[] {
  const source = readFileSync(join(root, file), 'utf8').replace(COMMENT, '');
  const found: string[] = [];
  for (const match of source.matchAll(IMPORT)) {
    const specifier = match[1] ?? '';
    if (!RELATIVE_SPECIFIER.test(specifier) || !CSS_FILE.test(specifier)) continue;
    const resolved = resolve(root, dirname(file), specifier);
    const target = toRepoPath(root, resolved);
    if (target.startsWith('..')) {
      throw new Error(`${file} imports ${specifier}, which is outside the repo`);
    }
    if (!existsSync(resolved)) {
      throw new Error(`${file} imports ${specifier}, which does not exist (${target})`);
    }
    found.push(target);
  }
  return found;
}

export function listStylesheets(
  root: string,
  entries: readonly string[] = STYLESHEET_ENTRIES,
): string[] {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const target of importsOf(root, file)) visit(target);
  };
  for (const entry of entries) {
    if (!existsSync(join(root, entry))) {
      throw new Error(`stylesheet entry ${entry} does not exist under ${root}`);
    }
    visit(entry);
  }
  return [...seen].sort();
}

export function findUnimportedStylesheets(
  root: string,
  entries: readonly string[] = STYLESHEET_ENTRIES,
): string[] {
  const shipped = new Set(listStylesheets(root, entries));
  return STYLESHEET_ROOTS.filter((top) => existsSync(join(root, top)))
    .flatMap((top) =>
      listFiles(join(root, top), { include: CSS_FILE, skipDirs: SKIPPED_DIRS }).map((rel) =>
        toRepoPath(root, join(root, top, rel)),
      ),
    )
    .filter((file) => !shipped.has(file))
    .sort();
}
