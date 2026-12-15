import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Docs name `pnpm <script>` commands. A command that package.json does not define is a stale
// instruction (the removed `pnpm ci:predict` stayed in the docs for weeks). DECISIONS.md is an
// append-only history that records removed commands on purpose, so it and the monthly archives
// under docs/decisions are skipped.

const ROOT_ARG_INDEX = 2;
const FAILURE_EXIT_CODE = 1;
const SKIPPED_FILES = new Set(['DECISIONS.md']);
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.next', 'coverage']);
const SKIPPED_PATHS = new Set(['docs/decisions']);
// Binaries of devDependencies, which `pnpm <bin>` runs without a script entry.
const PNPM_BUILTINS = new Set([
  'add',
  'audit',
  'config',
  'dedupe',
  'dlx',
  'exec',
  'i',
  'install',
  'list',
  'ls',
  'outdated',
  'patch',
  'patch-commit',
  'playwright',
  'biome',
  'prune',
  'rebuild',
  'remove',
  'rm',
  'run',
  'store',
  'up',
  'update',
  'why',
]);
// An inline-code mention, or a shell line at the start of a code line.
const COMMAND = /(?:`|^[ \t]*(?:\$ )?)pnpm (?:run )?([a-z][\w:-]*)/gm;

const root = resolve(process.argv[ROOT_ARG_INDEX] ?? process.cwd());

function markdownFiles(dir: string, depth: number): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (SKIPPED_PATHS.has(path.slice(root.length + 1))) continue;
      if (depth === 0 && (name === 'docs' || name === 'app')) found.push(...markdownFiles(path, 1));
      else if (depth > 0 && !SKIPPED_DIRS.has(name)) found.push(...markdownFiles(path, depth + 1));
    } else if (/\.mdx?$/.test(name) && !SKIPPED_FILES.has(name)) {
      found.push(path);
    }
  }
  return found;
}

const manifest = join(root, 'package.json');
if (!existsSync(manifest)) {
  console.error(`✗ doc-scripts: cannot find ${manifest}`);
  process.exit(FAILURE_EXIT_CODE);
}
const scripts = new Set(
  Object.keys((JSON.parse(readFileSync(manifest, 'utf8')) as { scripts?: object }).scripts ?? {}),
);

const stale: string[] = [];
let checked = 0;
for (const file of markdownFiles(root, 0)) {
  for (const match of readFileSync(file, 'utf8').matchAll(COMMAND)) {
    const name = match[1] ?? '';
    checked += 1;
    if (!scripts.has(name) && !PNPM_BUILTINS.has(name)) {
      stale.push(`${file.slice(root.length + 1)}: pnpm ${name}`);
    }
  }
}

if (stale.length === 0) {
  console.log(`✓ doc-scripts: ${checked} pnpm commands checked, 0 stale`);
  process.exit(0);
}
console.error(`✗ doc-scripts: ${stale.length} pnpm command(s) not in package.json scripts:`);
for (const line of new Set(stale)) console.error(`  ${line}`);
console.error('  Name the current command, or drop the claim. DECISIONS.md is exempt.');
process.exit(FAILURE_EXIT_CODE);
