import { appendFileSync } from 'node:fs';
import { gitText, showAtRef } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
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

function diffNonEmpty(base: string, head: string, paths: readonly string[]): boolean {
  return gitText(['diff', '--name-only', `${base}...${head}`, '--', ...paths]).length > 0;
}

function unclassifiedChanges(base: string, head: string): string[] {
  const args = ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`];
  return gitText(args, { trim: false })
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

function renderSlice(ref: string): string {
  const text = showAtRef(ref, PACKAGE_JSON);
  if (text === null || !isJson(text)) return ABSENT_SLICE;
  return renderProjection(text, showAtRef(ref, PNPM_SETTINGS) ?? '');
}

function aiMajorAtRef(ref: string): number | null {
  const text = showAtRef(ref, PACKAGE_JSON);
  return text === null ? null : aiMajor(text, showAtRef(ref, PNPM_SETTINGS) ?? '');
}

function aiLockAtRef(ref: string): string {
  const text = showAtRef(ref, LOCKFILE);
  return text === null ? ABSENT_SLICE : aiDependencyVersions(text).join(LINE_BREAK);
}

function evalCommandAtRef(ref: string): string {
  const text = showAtRef(ref, PACKAGE_JSON);
  return evalCommand(text === null || !isJson(text) ? '{}' : text);
}

function writeOutputs({ ai, app, ui, contact }: Categories): void {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) throw new Error('GITHUB_OUTPUT is not set');
  appendFileSync(file, `ai=${ai}\napp=${app}\nui=${ui}\ncontact=${contact}\n`);
}

function main(): void {
  if (process.env.EVENT_NAME !== PULL_REQUEST_EVENT) {
    writeOutputs({ ai: true, app: true, ui: true, contact: true });
    return;
  }
  const base = process.env.BASE_SHA;
  const head = process.env.HEAD_SHA;
  if (!base || !head) throw new Error('BASE_SHA / HEAD_SHA not set');
  const aiChanged = diffNonEmpty(base, head, AI_PATHS);
  const appChanged = diffNonEmpty(base, head, APP_PATHS);
  const uiChanged = diffNonEmpty(base, head, UI_PATHS);
  const contactChanged = diffNonEmpty(base, head, CONTACT_PATHS);
  const pkgRenderChanged = renderSlice(base) !== renderSlice(head);
  const aiMajorChanged = aiMajorAtRef(base) !== aiMajorAtRef(head);
  const aiLockChanged = aiLockAtRef(base) !== aiLockAtRef(head);
  const aiCommandChanged = evalCommandAtRef(base) !== evalCommandAtRef(head);
  const unknown = unclassifiedChanges(base, head);
  if (unknown.length > 0) {
    process.stdout.write(
      `${LOG_PREFIX} every job runs, no selector knows: ${unknown.join(LIST_SEPARATOR)}\n`,
    );
  }
  writeOutputs(
    computeCategories({
      aiChanged,
      appChanged,
      uiChanged,
      pkgRenderChanged,
      aiMajorChanged,
      aiLockChanged,
      aiCommandChanged,
      contactChanged,
      unknownChanged: unknown.length > 0,
    }),
  );
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${LOG_PREFIX} ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(EXIT_FAILURE);
  }
}
