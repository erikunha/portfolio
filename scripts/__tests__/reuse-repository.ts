import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const BRANCH = 'fix/thing';
export const SPEC_A = 'tests/e2e/a.spec.ts';
export const SPEC_B = 'tests/e2e/b.spec.ts';
export const SPEC_C = 'tests/e2e/journeys/c.spec.ts';
export const SPEC_D = 'tests/e2e/layout/d.spec.ts';
export const SPEC_READS = 'tests/e2e/reads.spec.ts';

const GIT_CONFIG = [
  'user.name=t',
  'user.email=t@t.test',
  'core.hooksPath=/dev/null',
  'maintenance.auto=false',
  'gc.auto=0',
].flatMap((entry) => ['-c', entry]);

const BASE_FILES: Record<string, string> = {
  'app/page.ts': 'export const page = 1;\n',
  '.github/workflows/ci.yml': 'name: CI\n',
  'docs/note.md': 'note\n',
  '__tests__/unit.test.ts': 'export {};\n',
  'tests/e2e/_helpers/shell.ts': 'export const shell = 1;\n',
  'tests/e2e/_helpers/wrapper.ts': "export * from './shell';\n",
  'tests/e2e/_helpers/words.ts': 'export const words = 1;\n',
  'tests/e2e/_helpers/reader.ts': "import { readFileSync } from 'node:fs';\n",
  'tests/e2e/_helpers/inp-only.ts': 'export const inpOnly = 1;\n',
  'tests/e2e/fixtures/feed.json': '{}\n',
  [SPEC_A]: "import './_helpers/shell';\n",
  [SPEC_B]: "import './_helpers/words';\n",
  [SPEC_C]: "import '../_helpers/wrapper';\n",
  [SPEC_D]: 'export {};\n',
  [SPEC_READS]: "import './_helpers/reader';\n",
  'tests/inp/inp.spec.ts': "import '../e2e/_helpers/inp-only';\n",
};

export type Files = Record<string, string | null>;

const roots: string[] = [];
const seeds = new Map<string, Repository>();
const histories = new Map<string, History>();

export function removeTemporary(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  seeds.clear();
  histories.clear();
}

export function temporary(): string {
  const root = mkdtempSync(join(tmpdir(), 'reuse-specs-'));
  roots.push(root);
  return root;
}

export function write(root: string, files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    if (text === null) unlinkSync(join(root, file));
    else {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
  }
}

function handle(root: string) {
  const git = (...args: string[]): string =>
    execFileSync('git', [...GIT_CONFIG, ...args], { cwd: root, encoding: 'utf8' }).trim();
  const commit = (files: Files): string => {
    write(root, files);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'c');
    return git('rev-parse', 'HEAD');
  };
  const checkoutMerge = (baseSha: string, head: string): void => {
    git('checkout', '-q', '--detach', baseSha);
    git('merge', '-q', '--no-ff', '-m', 'merge', head);
  };
  return { root, git, commit, checkoutMerge };
}

type Repository = ReturnType<typeof handle> & { main: string };

export function repository(base: Files = {}, common: Files = BASE_FILES): Repository {
  const repo = handle(temporary());
  repo.git('init', '-q', '-b', 'main');
  const main = repo.commit({ ...common, ...base });
  repo.git('checkout', '-q', '-b', BRANCH);
  return { ...repo, main };
}

interface History {
  root: string;
  main: string;
  commits: string[];
}

function seed(base: Files, common: Files): Repository {
  const key = JSON.stringify([common, base]);
  const known = seeds.get(key) ?? repository(base, common);
  seeds.set(key, known);
  return known;
}

export function history(
  base: Files = {},
  changes: Files[] = [],
  common: Files = BASE_FILES,
): History {
  const key = JSON.stringify([common, base, changes]);
  const known = histories.get(key);
  if (known) return known;
  const origin = seed(base, common);
  const repo = handle(temporary());
  cpSync(origin.root, repo.root, { recursive: true });
  const commits = changes.map((files) => repo.commit(files));
  repo.checkoutMerge(origin.main, commits.at(-1) ?? origin.main);
  const built = { root: repo.root, main: origin.main, commits };
  histories.set(key, built);
  return built;
}
