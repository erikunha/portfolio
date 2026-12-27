import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { RunOptions, StepOutcome, VerifyStep } from '../ci/verify.ts';
import { gitText } from './git.ts';
import { treeFingerprint } from './tree-fingerprint.ts';

const RECORD_NAME = 'verify-record.json';
const RECORD_VERSION = 1;
const MAX_AGE_HOURS = 72;
const MS_PER_HOUR = 3_600_000;
const MAX_NAMED_FILES = 5;
const INSTALLED_LOCKFILE = 'node_modules/.pnpm/lock.yaml';
const RERUN_PREFIX = 'pnpm exec vitest run';
const FAIL_LINE = /^\s*FAIL\s+(?:\|[^|]*\|\s+)?(\S+\.test\.(?:ts|tsx|mjs))(?=\s|$)/gm;
const OVER_BUDGET_LINE = /^(\S+\.test\.(?:ts|tsx|mjs)) took \d+ms, over the /gm;
const SPEC_FAIL_LINE =
  /^\s*\d+\) (?:\[[^\]]+\] \u203a )?(\S+\.(?:spec|e2e)\.tsx?):\d+:\d+ \u203a /gm;
const SPEC_ROOT = 'tests';
const UNCOMMITTED_MARK = ' plus uncommitted changes';
const STOPPED = 'skipped: a step that failed before still fails';

interface Entry {
  status: 'passed' | 'failed';
  at: string;
  commit: string;
  identity: string;
  files: readonly string[];
}

type Entries = Record<string, Entry>;

type Runner = (steps: readonly VerifyStep[], options: RunOptions) => Promise<StepOutcome[]>;

export interface RememberOptions extends RunOptions {
  root: string;
  fresh: boolean;
  wholeAlways: string;
  run: Runner;
}

export function failedTestFiles(output: string, root: string): string[] {
  const text = stripVTControlCharacters(output);
  const named = [FAIL_LINE, OVER_BUDGET_LINE].flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match) => match[1] ?? ''),
  );
  return [...new Set(named)].filter((file) => existsSync(resolve(root, file))).sort();
}

export function failedSpecFiles(output: string, root: string): string[] {
  const named = [...stripVTControlCharacters(output).matchAll(SPEC_FAIL_LINE)].flatMap((match) =>
    [resolve(root, SPEC_ROOT, match[1] ?? ''), resolve(root, match[1] ?? '')]
      .filter((path) => existsSync(path))
      .slice(0, 1)
      .map((path) => relative(root, path)),
  );
  return [...new Set(named)].sort();
}

export function recordPath(root: string): string {
  return resolve(root, gitText(['rev-parse', '--git-path', RECORD_NAME], { cwd: root }));
}

const isNamedFile = (file: unknown): boolean =>
  typeof file === 'string' && resolve('/', file) !== '/';

function isEntry(value: unknown): value is Entry {
  const entry = value as Partial<Entry> | null;
  return (
    typeof entry === 'object' &&
    entry !== null &&
    (entry.status === 'passed' || entry.status === 'failed') &&
    typeof entry.commit === 'string' &&
    typeof entry.identity === 'string' &&
    Array.isArray(entry.files) &&
    entry.files.every(isNamedFile) &&
    Date.now() - Date.parse(String(entry.at)) <= MAX_AGE_HOURS * MS_PER_HOUR
  );
}

function readEntries(path: string): Entries {
  try {
    const record = JSON.parse(readFileSync(path, 'utf8'));
    if (record?.version !== RECORD_VERSION) return {};
    return Object.fromEntries(
      Object.entries(record.steps).filter((pair): pair is [string, Entry] => isEntry(pair[1])),
    );
  } catch {
    return {};
  }
}

function writeEntries(path: string, changes: Record<string, Entry | null>): void {
  const merged = Object.entries({ ...readEntries(path), ...changes }).filter(([, entry]) => entry);
  const staged = `${path}.${process.pid}`;
  try {
    writeFileSync(
      staged,
      JSON.stringify({ version: RECORD_VERSION, steps: Object.fromEntries(merged) }),
    );
    renameSync(staged, path);
  } catch (error) {
    process.stderr.write(`failure record not saved: ${error}\n`);
  }
}

function installedPackages(root: string): string {
  const path = resolve(root, INSTALLED_LOCKFILE);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

function identityOf(root: string): string {
  const indexed = gitText(['ls-files', '-z', '--cached'], { cwd: root, trim: false });
  return createHash('sha256')
    .update(
      JSON.stringify([
        treeFingerprint(root, []),
        indexed,
        process.version,
        installedPackages(root),
      ]),
    )
    .digest('hex');
}

function writeTimesOf(root: string): string {
  const listed = gitText(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    trim: false,
  });
  return JSON.stringify(
    listed
      .split('\0')
      .filter(Boolean)
      .map((file) => {
        const found = lstatSync(resolve(root, file), { throwIfNoEntry: false });
        return [file, found?.mtimeMs, found?.ctimeMs];
      }),
  );
}

function commitOf(root: string): string {
  const head = gitText(['rev-parse', '--short', 'HEAD'], { cwd: root });
  const dirty = gitText(['status', '--porcelain'], { cwd: root }) !== '';
  return dirty ? `${head}${UNCOMMITTED_MARK}` : head;
}

interface Session {
  path: string;
  identity: string;
  commit: string;
  writeTimes: string;
  entries: Entries;
}

function openSession(root: string, fresh: boolean): Session | undefined {
  try {
    const path = recordPath(root);
    const entries = fresh ? {} : readEntries(path);
    const writeTimes = writeTimesOf(root);
    return { path, identity: identityOf(root), commit: commitOf(root), writeTimes, entries };
  } catch (error) {
    process.stderr.write(`failure record not used, running everything: ${error}\n`);
    return undefined;
  }
}

function rerunStep(step: VerifyStep, entry: Entry, root: string): VerifyStep {
  const files = entry.files.filter((file) => existsSync(resolve(root, file)));
  if (files.length === 0) return { ...step, needs: [] };
  const named = files.length > MAX_NAMED_FILES ? `${files.length} files` : `${files.join(' ')}`;
  return { ...step, needs: [], files, command: `${RERUN_PREFIX} ${named} (failed before)` };
}

function reusedOutcome(step: VerifyStep, entry: Entry): StepOutcome {
  const when = entry.at.replace(/\.\d+Z$/, 'Z');
  return {
    id: step.id,
    command: `${step.command} (passed ${when} at ${entry.commit})`,
    verdict: 'reused',
    seconds: 0,
    output: '',
  };
}

function skippedOutcome(step: VerifyStep): StepOutcome {
  return { id: step.id, command: step.command, verdict: 'skipped', seconds: 0, output: STOPPED };
}

export const stoppedOnFailure = (outcomes: readonly StepOutcome[]): boolean =>
  outcomes.some(({ verdict, output }) => verdict === 'skipped' && output === STOPPED);

function without(step: VerifyStep, done: ReadonlySet<string>): VerifyStep {
  return { ...step, needs: step.needs.filter((need) => !done.has(need)) };
}

function entryFor(session: Session, status: Entry['status'], files: readonly string[]): Entry {
  const at = new Date().toISOString();
  return { status, files, at, commit: session.commit, identity: session.identity };
}

function forgetPass(path: string, id: string): void {
  if (readEntries(path)[id]?.status === 'passed') writeEntries(path, { [id]: null });
}

function saveFailure(outcome: StepOutcome, session: Session, options: RememberOptions): void {
  if (outcome.verdict !== 'failed') return;
  const found = failedTestFiles(outcome.output, options.root);
  const named = found.length > 0 ? found : (outcome.files ?? []);
  const files = outcome.id === options.wholeAlways ? named : [];
  writeEntries(session.path, { [outcome.id]: entryFor(session, 'failed', files) });
}

function savePasses(
  steps: readonly VerifyStep[],
  outcomes: readonly StepOutcome[],
  session: Session,
  root: string,
): void {
  const untouched =
    writeTimesOf(root) === session.writeTimes && identityOf(root) === session.identity;
  const reusable = new Set(steps.filter((step) => step.contentOnly).map((step) => step.id));
  const changes = outcomes
    .filter((outcome) => outcome.verdict === 'passed' && outcome.files === undefined)
    .map(({ id }) => {
      const kept = untouched && reusable.has(id);
      return [id, kept ? entryFor(session, 'passed', []) : null];
    });
  writeEntries(session.path, Object.fromEntries(changes));
}

export async function runRemembering(
  steps: readonly VerifyStep[],
  options: RememberOptions,
): Promise<StepOutcome[]> {
  const { root, run, execute, concurrency, onFinish } = options;
  const session = openSession(root, options.fresh);
  const settled = (outcome: StepOutcome): void => {
    if (session !== undefined) saveFailure(outcome, session, options);
    onFinish?.(outcome);
  };
  const started: RunOptions['execute'] = (step) => {
    if (session !== undefined) forgetPass(session.path, step.id);
    return execute(step);
  };
  const pass = (list: readonly VerifyStep[]) =>
    run(list, { execute: started, concurrency, onFinish: settled });
  if (session === undefined) return pass(steps);

  const failedBefore = steps.filter((step) => session.entries[step.id]?.status === 'failed');
  const reused = steps.flatMap((step) => {
    const entry = session.entries[step.id];
    const same = entry?.status === 'passed' && entry.identity === session.identity;
    return same && step.contentOnly ? [reusedOutcome(step, entry)] : [];
  });
  const rerun = await pass(
    failedBefore.map((step) => rerunStep(step, session.entries[step.id] as Entry, root)),
  );
  const first = rerun.filter((outcome) => outcome.notRun !== true);
  const stillRed = first.some((outcome) => outcome.verdict !== 'passed');
  const done = new Set([
    ...reused.map((outcome) => outcome.id),
    ...first.filter((outcome) => !outcome.files).map((outcome) => outcome.id),
  ]);
  const rest = steps.filter((step) => !done.has(step.id));
  const later = stillRed
    ? rest.map(skippedOutcome)
    : await pass(rest.map((step) => without(step, done)));
  const outcomes = [...first, ...reused, ...later];
  savePasses(steps, outcomes, session, root);
  return outcomes;
}

export interface StageRecord {
  failedFiles: (id: string) => readonly string[] | undefined;
  failed: (id: string, files: readonly string[]) => void;
  passed: (id: string) => void;
}

export function openStageRecord(
  root: string,
  fresh: boolean,
  owner: string,
): StageRecord | undefined {
  const session = openSession(root, fresh);
  if (session === undefined) return undefined;
  const key = (id: string): string => `${owner}/${id}`;
  return {
    failedFiles: (id) => {
      const entry = session.entries[key(id)];
      if (entry?.status !== 'failed') return undefined;
      return entry.files.filter((file) => existsSync(resolve(root, file)));
    },
    failed: (id, files) => {
      writeEntries(session.path, { [key(id)]: entryFor(session, 'failed', files) });
    },
    passed: (id) => writeEntries(session.path, { [key(id)]: null }),
  };
}
