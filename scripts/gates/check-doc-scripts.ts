import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../lib/is-main.ts';

const ROOT_ARG_INDEX = 2;
const SUCCESS_EXIT_CODE = 0;
const FAILURE_EXIT_CODE = 1;
const SKIPPED_FILES = new Set(['DECISIONS.md']);
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.next', 'coverage']);
const SKIPPED_PATHS = new Set(['docs/decisions', '.claude/worktrees']);
const AGENT_DIRS = new Set(['.agents', '.claude']);
const SCANNED_ROOT_DIRS = new Set(['docs', 'app', ...AGENT_DIRS]);
const RECORDS_DIR = 'docs/adr/';
const RETIRED_IN_RECORDS = new Set(['baseline:capture', 'baseline:classify', 'baseline:compare']);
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
const COMMAND = /(?:`|^[ \t]*(?:\$ )?)pnpm (?:run )?([a-z][\w:-]*)/gm;

function childDepth(name: string, depth: number): number | undefined {
  if (depth === 0) return SCANNED_ROOT_DIRS.has(name) ? 1 : undefined;
  return SKIPPED_DIRS.has(name) ? undefined : depth + 1;
}

function isPersonalLink(root: string, path: string): boolean {
  const [top = ''] = path.slice(root.length + 1).split('/');
  return AGENT_DIRS.has(top) && lstatSync(path).isSymbolicLink();
}

function markdownFiles(root: string, dir: string, depth: number): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (isPersonalLink(root, path)) continue;
    if (statSync(path).isDirectory()) {
      if (SKIPPED_PATHS.has(path.slice(root.length + 1))) continue;
      const next = childDepth(name, depth);
      if (next !== undefined) found.push(...markdownFiles(root, path, next));
    } else if (/\.mdx?$/.test(name) && !SKIPPED_FILES.has(name)) {
      found.push(path);
    }
  }
  return found;
}

export function checkDocScripts(rootArgument: string | undefined): number {
  const root = resolve(rootArgument ?? process.cwd());

  const manifest = join(root, 'package.json');
  if (!existsSync(manifest)) {
    console.error(`✗ doc-scripts: cannot find ${manifest}`);
    return FAILURE_EXIT_CODE;
  }
  const scripts = new Set(
    Object.keys((JSON.parse(readFileSync(manifest, 'utf8')) as { scripts?: object }).scripts ?? {}),
  );

  const stale: string[] = [];
  let checked = 0;
  for (const file of markdownFiles(root, root, 0)) {
    for (const match of readFileSync(file, 'utf8').matchAll(COMMAND)) {
      const name = match[1] ?? '';
      checked += 1;
      const relative = file.slice(root.length + 1);
      const retired = relative.startsWith(RECORDS_DIR) && RETIRED_IN_RECORDS.has(name);
      if (!retired && !scripts.has(name) && !PNPM_BUILTINS.has(name)) {
        stale.push(`${relative}: pnpm ${name}`);
      }
    }
  }

  if (stale.length === 0) {
    console.log(`✓ doc-scripts: ${checked} pnpm commands checked, 0 stale`);
    return SUCCESS_EXIT_CODE;
  }
  console.error(`✗ doc-scripts: ${stale.length} pnpm command(s) not in package.json scripts:`);
  for (const line of new Set(stale)) console.error(`  ${line}`);
  console.error('  Name the current command, or drop the claim. DECISIONS.md is exempt.');
  return FAILURE_EXIT_CODE;
}

if (isMain(import.meta.url)) process.exit(checkDocScripts(process.argv[ROOT_ARG_INDEX]));
