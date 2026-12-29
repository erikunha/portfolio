import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';

const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const GIT_MAX_BUFFER_MIB = 256;
export const GIT_MAX_BUFFER_BYTES = GIT_MAX_BUFFER_MIB * BYTES_PER_MIB;
const GIT_OK = 0;
const NUL = '\0';
const FULL_COMMIT_NAME = /^[0-9a-f]{40}$/;

export interface GitOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  trim?: boolean;
  strictUtf8?: boolean;
}

interface GitRun {
  status: number | null;
  stdout: Buffer;
  stderr: Buffer;
}

function runGit(args: string[], { cwd, env }: GitOptions): GitRun {
  const result = spawnSync('git', args, {
    cwd,
    env,
    maxBuffer: GIT_MAX_BUFFER_BYTES,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function gitText(args: string[], opts: GitOptions = {}): string {
  const result = runGit(args, opts);
  if (result.status !== GIT_OK) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  if (opts.strictUtf8 && !isUtf8(result.stdout)) throw new Error('Git output is not valid UTF-8');
  const output = result.stdout.toString('utf8');
  return opts.trim === false ? output : output.trim();
}

export function isAbsentCommit(ref: string, opts: GitOptions = {}): boolean {
  if (!FULL_COMMIT_NAME.test(ref)) return false;
  return runGit(['cat-file', '-e', `${ref}^{commit}`], opts).status !== GIT_OK;
}

export function trackedFiles(pathspecs: string[] = [], opts: GitOptions = {}): string[] {
  const args = pathspecs.length > 0 ? ['ls-files', '-z', '--', ...pathspecs] : ['ls-files', '-z'];
  return gitText(args, { ...opts, trim: false })
    .split(NUL)
    .filter(Boolean);
}

export function showAtRef(ref: string, path: string, opts: GitOptions = {}): string | null {
  const result = runGit(['show', `${ref}:${path}`], opts);
  return result.status === GIT_OK ? result.stdout.toString('utf8') : null;
}
