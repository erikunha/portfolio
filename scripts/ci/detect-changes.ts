import { appendFileSync } from 'node:fs';
import { type GitOptions, gitText, showAtRef } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import { readOnce } from '../lib/read-once.ts';
import {
  AI_PATHS,
  APP_PATHS,
  CONTACT_PATHS,
  isClassified,
  UI_PATHS,
} from './detect-changes-paths.ts';
import { settingsBlocks } from './pnpm-settings-lines.ts';

const PULL_REQUEST_EVENT = 'pull_request';
const AI_DEPENDENCY_NAME = /^(ai|@ai-sdk\/.+)$/;
const EVAL_SCRIPT_NAMES = ['preask:eval', 'ask:eval', 'postask:eval'] as const;
const LOCK_PACKAGE_KEY = /^ {2}'?((?:@[^/@\s']+\/)?[^@\s'/][^@\s']*)@([^\s'(:]+)[^']*'?:$/;
const LEADING_NON_DIGITS = /^\D+/;
const DECIMAL_RADIX = 10;
const EXIT_FAILURE = 1;
const LINE_BREAK = '\n';
const NUL = '\0';
const LIST_SEPARATOR = ', ';
const ABSENT_SLICE = 'null';
const PACKAGE_JSON = 'package.json';
const PNPM_SETTINGS = 'pnpm-workspace.yaml';
const RENDER_SETTING_KEYS = ['overrides', 'patchedDependencies', 'allowBuilds'] as const;
const LOCKFILE = 'pnpm-lock.yaml';
const LOG_PREFIX = '[detect-changes]';

export interface ChangeSignals {
  aiChanged: boolean;
  appChanged: boolean;
  uiChanged: boolean;
  pkgRenderChanged: boolean;
  aiMajorChanged?: boolean;
  aiLockChanged?: boolean;
  aiCommandChanged?: boolean;
  contactChanged?: boolean;
  unknownChanged?: boolean;
}

export interface Categories {
  ai: boolean;
  app: boolean;
  ui: boolean;
  contact: boolean;
}

export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJSON).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJSON(record[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

export function aiDependencyVersions(lockText: string): string[] {
  const found = new Set<string>();
  for (const line of lockText.split(LINE_BREAK)) {
    const match = LOCK_PACKAGE_KEY.exec(line);
    const name = match?.[1];
    if (match && name !== undefined && AI_DEPENDENCY_NAME.test(name)) {
      found.add(`${name}@${match[2]}`);
    }
  }
  return [...found].sort();
}

export function computeCategories({
  aiChanged,
  appChanged,
  uiChanged,
  pkgRenderChanged,
  aiMajorChanged,
  aiLockChanged,
  aiCommandChanged,
  contactChanged,
  unknownChanged,
}: ChangeSignals): Categories {
  if (unknownChanged) return { ai: true, app: true, ui: true, contact: true };
  return {
    ai: aiChanged || Boolean(aiMajorChanged) || Boolean(aiLockChanged) || Boolean(aiCommandChanged),
    app: appChanged,
    ui: uiChanged || pkgRenderChanged,
    contact: Boolean(contactChanged),
  };
}

interface PackageJsonShape {
  dependencies?: { ai?: unknown };
  devDependencies?: { ai?: unknown };
  browserslist?: unknown;
  scripts?: Record<string, unknown>;
}

export function evalCommand(pkgJsonString: string): string {
  const { scripts } = JSON.parse(pkgJsonString) as PackageJsonShape;
  return canonicalJSON(EVAL_SCRIPT_NAMES.map((name) => scripts?.[name]));
}

function aiOverride(settingsText: string): string | undefined {
  const [overrides] = settingsBlocks(settingsText, ['overrides']);
  return overrides?.entries.get('ai');
}

export function aiMajor(pkgJsonString: string, settingsText = ''): number | null {
  const override = aiOverride(settingsText);
  try {
    const pkg = JSON.parse(pkgJsonString) as PackageJsonShape | null;
    const spec = override ?? pkg?.dependencies?.ai ?? pkg?.devDependencies?.ai;
    if (typeof spec !== 'string') return null;
    const major = Number.parseInt(spec.replace(LEADING_NON_DIGITS, ''), DECIMAL_RADIX);
    return Number.isNaN(major) ? null : major;
  } catch {
    return null;
  }
}

function diffNonEmpty(
  base: string,
  head: string,
  paths: readonly string[],
  repository: GitOptions,
): boolean {
  const args = ['diff', '--name-only', `${base}...${head}`, '--', ...paths];
  return gitText(args, repository).length > 0;
}

function unclassifiedChanges(base: string, head: string, repository: GitOptions): string[] {
  const args = ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`];
  return gitText(args, { ...repository, trim: false })
    .split(NUL)
    .filter((file) => file !== '' && !isClassified(file));
}

export function renderProjection(pkgText: string, settingsText: string): string {
  const pkg = JSON.parse(pkgText) as PackageJsonShape;
  const settings = settingsBlocks(settingsText, RENDER_SETTING_KEYS).map((block) => block.lines);
  return canonicalJSON({ browserslist: pkg.browserslist ?? null, settings });
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

interface Manifests {
  packageText: string | null;
  settingsText: string;
}

function manifestsAt(ref: string, repository: GitOptions): Manifests {
  return {
    packageText: showAtRef(ref, PACKAGE_JSON, repository),
    settingsText: showAtRef(ref, PNPM_SETTINGS, repository) ?? '',
  };
}

function renderSlice({ packageText, settingsText }: Manifests): string {
  if (packageText === null || !isJson(packageText)) return ABSENT_SLICE;
  return renderProjection(packageText, settingsText);
}

function aiMajorOf({ packageText, settingsText }: Manifests): number | null {
  return packageText === null ? null : aiMajor(packageText, settingsText);
}

function aiLockAtRef(ref: string, repository: GitOptions): string {
  const text = showAtRef(ref, LOCKFILE, repository);
  return text === null ? ABSENT_SLICE : aiDependencyVersions(text).join(LINE_BREAK);
}

function evalCommandOf({ packageText }: Manifests): string {
  return evalCommand(packageText === null || !isJson(packageText) ? '{}' : packageText);
}

function writeOutputs({ ai, app, ui, contact }: Categories, file: string | undefined): void {
  if (!file) throw new Error('GITHUB_OUTPUT is not set');
  appendFileSync(file, `ai=${ai}\napp=${app}\nui=${ui}\ncontact=${contact}\n`);
}

function selectCategories({ env, cwd }: Invocation): Categories {
  if (env.EVENT_NAME !== PULL_REQUEST_EVENT) {
    return { ai: true, app: true, ui: true, contact: true };
  }
  const base = env.BASE_SHA;
  const head = env.HEAD_SHA;
  if (!base || !head) throw new Error('BASE_SHA / HEAD_SHA not set');
  const repository = { env, ...(cwd === undefined ? {} : { cwd }) };
  const manifests = readOnce((ref: string) => manifestsAt(ref, repository));
  const changedUnder = (paths: readonly string[]) => diffNonEmpty(base, head, paths, repository);
  const differs = <Value>(read: (ref: string) => Value) => read(base) !== read(head);
  const aiChanged = changedUnder(AI_PATHS);
  const appChanged = changedUnder(APP_PATHS);
  const uiChanged = changedUnder(UI_PATHS);
  const contactChanged = changedUnder(CONTACT_PATHS);
  const pkgRenderChanged = differs((ref) => renderSlice(manifests(ref)));
  const aiMajorChanged = differs((ref) => aiMajorOf(manifests(ref)));
  const aiLockChanged = differs((ref) => aiLockAtRef(ref, repository));
  const aiCommandChanged = differs((ref) => evalCommandOf(manifests(ref)));
  const unknown = unclassifiedChanges(base, head, repository);
  if (unknown.length > 0) {
    process.stdout.write(
      `${LOG_PREFIX} every job runs, no selector knows: ${unknown.join(LIST_SEPARATOR)}\n`,
    );
  }
  return computeCategories({
    aiChanged,
    appChanged,
    uiChanged,
    pkgRenderChanged,
    aiMajorChanged,
    aiLockChanged,
    aiCommandChanged,
    contactChanged,
    unknownChanged: unknown.length > 0,
  });
}

interface Invocation {
  env: NodeJS.ProcessEnv;
  cwd?: string;
  err?: (text: string) => void;
}

export function main(invocation: Invocation): number {
  const { env, err = (text) => process.stderr.write(text) } = invocation;
  try {
    writeOutputs(selectCategories(invocation), env.GITHUB_OUTPUT);
    return 0;
  } catch (error) {
    err(`${LOG_PREFIX} ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT_FAILURE;
  }
}

if (isMain(import.meta.url)) process.exitCode = main({ env: process.env });
