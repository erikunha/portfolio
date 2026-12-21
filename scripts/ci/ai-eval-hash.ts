import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trackedFiles } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import { aiDependencyVersions } from './detect-changes.ts';
import { AI_PATHS } from './detect-changes-paths.ts';

const HASH_ALGORITHM = 'sha256';
const DIGEST_ENCODING = 'hex';
const LOCKFILE = 'pnpm-lock.yaml';
const LOCK_LABEL = 'ai-lock';
const FIELD_SEPARATOR = '\t';
const LINE_BREAK = '\n';
const LIST_SEPARATOR = ',';
const ABSENT_LOCK = 'null';
const OUTPUT_KEY = 'hash';
const EXIT_FAILURE = 1;
const LOG_PREFIX = '[ai-eval-hash]';
const TEST_FILE = /(?:^|\/)(?:__tests__|testing)\/|\.(?:test|spec|e2e)\.tsx?$/;

export const AI_EVAL_HASH_PATHSPECS: readonly string[] = AI_PATHS;

export interface AiEvalHashOptions {
  root?: string;
  pathspecs?: readonly string[];
}

export interface AiEvalHash {
  hash: string;
  files: string[];
}

const digest = (data: string | Buffer): string =>
  createHash(HASH_ALGORITHM).update(data).digest(DIGEST_ENCODING);

export function aiEvalInputFiles({
  root = process.cwd(),
  pathspecs = AI_EVAL_HASH_PATHSPECS,
}: AiEvalHashOptions = {}): string[] {
  return trackedFiles([...pathspecs], { cwd: root })
    .filter((file) => !TEST_FILE.test(file))
    .sort();
}

function aiLockSlice(root: string): string {
  const path = join(root, LOCKFILE);
  return existsSync(path)
    ? aiDependencyVersions(readFileSync(path, 'utf8')).join(LIST_SEPARATOR)
    : ABSENT_LOCK;
}

export function aiEvalHash(options: AiEvalHashOptions = {}): AiEvalHash {
  const root = options.root ?? process.cwd();
  const files = aiEvalInputFiles({ ...options, root });
  const lines = files.map(
    (file) => `${file}${FIELD_SEPARATOR}${digest(readFileSync(join(root, file)))}`,
  );
  lines.push(`${LOCK_LABEL}${FIELD_SEPARATOR}${aiLockSlice(root)}`);
  return { hash: digest(lines.join(LINE_BREAK)), files };
}

function main(): void {
  const { hash, files } = aiEvalHash();
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `${OUTPUT_KEY}=${hash}${LINE_BREAK}`);
  process.stdout.write(`${LOG_PREFIX} ${files.length} input files, hash ${hash}${LINE_BREAK}`);
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${LOG_PREFIX} ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(EXIT_FAILURE);
  }
}
