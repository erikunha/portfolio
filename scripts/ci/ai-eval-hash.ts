import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trackedFiles } from '../lib/git.ts';
import { importClosure } from '../lib/import-closure.ts';
import { isMain } from '../lib/is-main.ts';
import {
  AI_EVAL_CLASSIFICATION,
  AI_EVAL_PAY_ENTRY,
  AI_EVAL_PAY_UNIMPORTED,
  AI_EVAL_PROMPT_BASELINE,
} from './ai-eval-inputs.ts';
import { aiDependencyVersions, evalCommand } from './detect-changes.ts';

const HASH_ALGORITHM = 'sha256';
const DIGEST_ENCODING = 'hex';
const LOCKFILE = 'pnpm-lock.yaml';
const LOCK_LABEL = 'ai-lock';
const PROMPT_LABEL = 'ai-prompt';
const PACKAGE_JSON = 'package.json';
const COMMAND_LABEL = 'ai-eval-command';
const FIELD_SEPARATOR = '\t';
const LINE_BREAK = '\n';
const LIST_SEPARATOR = ',';
const ABSENT = 'null';
const OUTPUT_KEY = 'hash';
const EXIT_FAILURE = 1;
const MERGE_BASE_FLAG = '--merge-base';
const LOG_PREFIX = '[ai-eval-hash]';
export interface AiEvalHashOptions {
  root?: string;
  entryMayBeAbsent?: boolean;
}

export interface AiEvalHash {
  hash: string;
  files: string[];
}

const digest = (data: string | Buffer): string =>
  createHash(HASH_ALGORITHM).update(data).digest(DIGEST_ENCODING);

const { heldByThePromptBaseline, cannotChangeAnAnswer } = AI_EVAL_CLASSIFICATION;

const NOT_HASHED_AS_FILES: ReadonlySet<string> = new Set([
  ...heldByThePromptBaseline,
  ...Object.values(cannotChangeAnAnswer).flat(),
]);

export function aiEvalInputFiles({
  root = process.cwd(),
  entryMayBeAbsent = false,
}: AiEvalHashOptions = {}): string[] {
  if (entryMayBeAbsent && !existsSync(join(root, AI_EVAL_PAY_ENTRY))) return [];
  const shaping = importClosure([AI_EVAL_PAY_ENTRY], root).filter(
    (file) => !NOT_HASHED_AS_FILES.has(file),
  );
  return trackedFiles([...shaping, ...AI_EVAL_PAY_UNIMPORTED], { cwd: root }).sort();
}

function fileSlice(root: string, name: string, slice: (text: string) => string): string {
  const path = join(root, name);
  return existsSync(path) ? slice(readFileSync(path, 'utf8')) : ABSENT;
}

function promptBaseline(root: string, mayBeAbsent: boolean): string {
  if (mayBeAbsent && !existsSync(join(root, AI_EVAL_PROMPT_BASELINE))) return ABSENT;
  return digest(readFileSync(join(root, AI_EVAL_PROMPT_BASELINE)));
}

export function aiEvalHash(options: AiEvalHashOptions = {}): AiEvalHash {
  const root = options.root ?? process.cwd();
  const files = aiEvalInputFiles({ ...options, root });
  const lines = files.map(
    (file) => `${file}${FIELD_SEPARATOR}${digest(readFileSync(join(root, file)))}`,
  );
  const versions = (text: string) => aiDependencyVersions(text).join(LIST_SEPARATOR);
  const prompt = promptBaseline(root, options.entryMayBeAbsent ?? false);
  lines.push(`${PROMPT_LABEL}${FIELD_SEPARATOR}${prompt}`);
  lines.push(`${LOCK_LABEL}${FIELD_SEPARATOR}${fileSlice(root, LOCKFILE, versions)}`);
  lines.push(`${COMMAND_LABEL}${FIELD_SEPARATOR}${fileSlice(root, PACKAGE_JSON, evalCommand)}`);
  return { hash: digest(lines.join(LINE_BREAK)), files };
}

function main(): void {
  const { hash, files } = aiEvalHash({
    entryMayBeAbsent: process.argv.includes(MERGE_BASE_FLAG),
  });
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
