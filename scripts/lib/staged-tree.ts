import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type GitOptions, gitText } from './git.ts';

const HEAD = 'HEAD';
const UNBORN_HEAD = 1;
const GIT_OK = 0;
const GIT_VARIABLE = 'GIT_';
const MODULES = 'node_modules';
const LINE_END = /\n$/;

function sourceHead(source: GitOptions): string | null {
  const result = spawnSync('git', ['rev-parse', '--verify', '--quiet', HEAD], {
    ...source,
    encoding: 'utf8',
  });
  if (result.status === GIT_OK) return result.stdout.trim();
  if (result.status === UNBORN_HEAD) {
    gitText(['symbolic-ref', HEAD], source);
    return null;
  }
  throw new Error(`Cannot read HEAD: ${result.stderr}`);
}

export function withStagedTree<T>(
  run: (cwd: string, env: NodeJS.ProcessEnv) => T,
  root = process.cwd(),
  env = process.env,
): T {
  const source = { cwd: root, env };
  const head = sourceHead(source);
  const tree = gitText(['write-tree'], source);
  const objects = gitText(['rev-parse', '--path-format=absolute', '--git-path', 'objects'], {
    ...source,
    trim: false,
  }).replace(LINE_END, '');
  const format = gitText(['rev-parse', '--show-object-format'], source);
  const isolated = { ...env };
  for (const key of Object.keys(isolated)) {
    if (key.startsWith(GIT_VARIABLE)) delete isolated[key];
  }
  const cwd = mkdtempSync(join(tmpdir(), 'staged-tree-'));
  const target = { cwd, env: isolated };
  try {
    gitText(['init', '--quiet', '--template=', `--object-format=${format}`], target);
    writeFileSync(join(cwd, '.git', 'objects', 'info', 'alternates'), `${objects}\n`);
    if (head !== null) gitText(['update-ref', '--no-deref', HEAD, head], target);
    gitText(['read-tree', tree], target);
    gitText(['checkout-index', '--all'], target);
    symlinkSync(resolve(root, MODULES), join(cwd, MODULES));

    const result = run(cwd, isolated);
    if (sourceHead(source) !== head || gitText(['write-tree'], source) !== tree) {
      throw new Error('HEAD or staged tree changed during verification');
    }
    return result;
  } finally {
    rmSync(cwd, { recursive: true });
  }
}
