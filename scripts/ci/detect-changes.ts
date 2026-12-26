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

const PULL_REQUEST_EVENT = 'pull_request';
const AI_DEPENDENCY_NAME = /^(ai|@ai-sdk\/.+)$/;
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
const TOP_LEVEL_LINE = /^[^\s#]/;
const BLANK_OR_COMMENT_LINE = /^\s*(#.*)?$/;
const AI_OVERRIDE_LINE = /^\s+(?:'ai'|"ai"|ai):\s*['"]?([^'"\s#]+)/;
const LOCKFILE = 'pnpm-lock.yaml';
const LOG_PREFIX = '[detect-changes]';

export interface ChangeSignals {
  aiChanged: boolean;
  appChanged: boolean;
  uiChanged: boolean;
  pkgRenderChanged: boolean;
  aiMajorChanged?: boolean;
  aiLockChanged?: boolean;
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
  contactChanged,
  unknownChanged,
}: ChangeSignals): Categories {
  if (unknownChanged) return { ai: true, app: true, ui: true, contact: true };
  return {
    ai: aiChanged || Boolean(aiMajorChanged) || Boolean(aiLockChanged),
    app: appChanged,
    ui: uiChanged || pkgRenderChanged,
    contact: Boolean(contactChanged),
  };
}

interface PackageJsonShape {
  dependencies?: { ai?: unknown };
  devDependencies?: { ai?: unknown };
  browserslist?: unknown;
}

function settingsBlock(text: string, key: string): string[] {
  const lines = text.split(LINE_BREAK);
  const start = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => TOP_LEVEL_LINE.test(line));
  const body = end === -1 ? rest : rest.slice(0, end);
  return [lines[start] ?? '', ...body.filter((line) => !BLANK_OR_COMMENT_LINE.test(line))];
}

function aiOverride(settingsText: string): string | undefined {
  for (const line of settingsBlock(settingsText, 'overrides')) {
    const spec = AI_OVERRIDE_LINE.exec(line)?.[1];
    if (spec !== undefined) return spec;
  }
  return undefined;
}

export function aiMajor(pkgJsonString: string, settingsText = ''): number | null {
  try {
    const pkg = JSON.parse(pkgJsonString) as PackageJsonShape | null;
    const spec = aiOverride(settingsText) ?? pkg?.dependencies?.ai ?? pkg?.devDependencies?.ai;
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
  const settings = RENDER_SETTING_KEYS.map((key) => settingsBlock(settingsText, key));
  return canonicalJSON({ browserslist: pkg.browserslist ?? null, settings });
}

function renderSlice(ref: string): string {
  const text = showAtRef(ref, PACKAGE_JSON);
  if (text === null) return ABSENT_SLICE;
  try {
    return renderProjection(text, showAtRef(ref, PNPM_SETTINGS) ?? '');
  } catch {
    return ABSENT_SLICE;
  }
}

function aiMajorAtRef(ref: string): number | null {
  const text = showAtRef(ref, PACKAGE_JSON);
  return text === null ? null : aiMajor(text, showAtRef(ref, PNPM_SETTINGS) ?? '');
}

function aiLockAtRef(ref: string): string {
  const text = showAtRef(ref, LOCKFILE);
  return text === null ? ABSENT_SLICE : aiDependencyVersions(text).join(LINE_BREAK);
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
