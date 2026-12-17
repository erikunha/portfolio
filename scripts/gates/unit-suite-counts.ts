import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trackedFiles } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';

const REAL_WAIT_TIMEOUT_MS = 10_000;

export const UNIT_COUNT_IDS = [
  'unit/owned-mocks',
  'unit/ai-mock-files',
  'unit/local-fakes',
  'unit/fireevent-files',
  'unit/real-wait-files',
  'unit/query-lines',
  'unit/reset-modules-files',
] as const;

type UnitCountId = (typeof UNIT_COUNT_IDS)[number];

const UNIT_FILE = /\.test\.tsx?$/;
const NON_UNIT_DIR = /(?:^|\/)tests\/(?:e2e|visual|a11y)\//;
const POLICY_FILE = /^(?:__tests__\/(?:meta|ci)\/|scripts\/__tests__\/).*\.test\.(?:ts|mjs)$/;
const SUPPORT_DIR = /(?:^|\/)tests\/support\//;
const UI_FILE = /\.test\.tsx$|\.dom\.test\.ts$/;

const OWNED_MOCK = /\bvi\s*\.\s*(?:mock|doMock)\s*\(\s*(['"`])(?:@\/|\.)/g;
const AI_MOCK = /\bvi\s*\.\s*(?:mock|doMock)\s*\(\s*(['"`])ai\1/;
const GLOBAL_STUB =
  /\bstubGlobal\s*\(\s*['"`](?:IntersectionObserver|ResizeObserver|Worker|matchMedia)['"`]\s*,\s*(?!undefined\b)\S/;
const GLOBAL_ASSIGN =
  /\.\s*(?:IntersectionObserver|ResizeObserver|Worker|matchMedia)\s*=(?!=)|defineProperty\s*\([^,]+,\s*['"`](?:IntersectionObserver|ResizeObserver|Worker|matchMedia)['"`]/;
const FIRE_EVENT_IMPORT = /import\s*(?:type\s*)?\{[^}]*\bfireEvent\b[^}]*\}\s*from/;
const RESET_MODULES = /\bvi\s*\.\s*resetModules\s*\(/;
const PROMISE_TIMEOUT =
  /new\s+Promise\s*\([^)]*setTimeout|new\s+Promise\s*\(\s*\([^)]*\)\s*=>\s*setTimeout/;
const REAL_WAIT_CALL = /\bwaitForTimeout\s*\(|\bsleep\s*\(/;
const TIMEOUT_ARG = /,\s*(\d[\d_]*)\s*\)\s*;?\s*$|\btimeout\s*:\s*(\d[\d_]*)/gm;
const QUERY_LINE = /querySelector/;
const REPO_WIDE_QUERY_FILES: ReadonlySet<string> = new Set([
  '__tests__/branch-coverage-gaps.test.tsx',
  '__tests__/component-nav.test.tsx',
  '__tests__/css-paint-cost.dom.test.ts',
  '__tests__/helpers/shell.dom.test.ts',
  '__tests__/hire-action-labels.test.tsx',
  '__tests__/identity-keep-tail.test.tsx',
  '__tests__/meta/dom-ts-tests.test.ts',
  '__tests__/reading-views.test.tsx',
  '__tests__/signal-color-sentences.test.tsx',
  '__tests__/skip-to-content.dom.test.ts',
  'content/section-registry.dom.test.ts',
]);

const matchCount = (text: string, pattern: RegExp): number => [...text.matchAll(pattern)].length;

function hasSlowTimeout(text: string): boolean {
  return [...text.matchAll(TIMEOUT_ARG)].some((match) => {
    const value = Number((match[1] ?? match[2] ?? '0').replaceAll('_', ''));
    return value >= REAL_WAIT_TIMEOUT_MS;
  });
}

function hasRealWait(text: string): boolean {
  return PROMISE_TIMEOUT.test(text) || REAL_WAIT_CALL.test(text) || hasSlowTimeout(text);
}

function hasLocalFake(text: string): boolean {
  return GLOBAL_STUB.test(text) || GLOBAL_ASSIGN.test(text);
}

function addFileCounts(counts: Record<UnitCountId, number>, file: string, text: string): void {
  const policy = POLICY_FILE.test(file);
  const flags: [UnitCountId, boolean][] = [
    ['unit/ai-mock-files', AI_MOCK.test(text)],
    ['unit/local-fakes', !SUPPORT_DIR.test(file) && hasLocalFake(text)],
    ['unit/fireevent-files', FIRE_EVENT_IMPORT.test(text)],
    ['unit/real-wait-files', !policy && hasRealWait(text)],
    ['unit/reset-modules-files', RESET_MODULES.test(text)],
  ];
  for (const [id, hit] of flags) if (hit) counts[id] += 1;
  counts['unit/owned-mocks'] += matchCount(text, OWNED_MOCK);
  if (!policy && UI_FILE.test(file) && !REPO_WIDE_QUERY_FILES.has(file)) {
    counts['unit/query-lines'] += text.split('\n').filter((line) => QUERY_LINE.test(line)).length;
  }
}

export function unitSuiteCounts(root: string): Record<UnitCountId, number> {
  const counts = Object.fromEntries(UNIT_COUNT_IDS.map((id) => [id, 0])) as Record<
    UnitCountId,
    number
  >;
  const unitFiles = trackedFiles([], { cwd: root }).filter(
    (file) => UNIT_FILE.test(file) && !NON_UNIT_DIR.test(file),
  );
  for (const file of unitFiles) addFileCounts(counts, file, readFileSync(join(root, file), 'utf8'));
  return counts;
}

if (isMain(import.meta.url)) {
  const counts = unitSuiteCounts(process.cwd());
  for (const id of UNIT_COUNT_IDS) process.stdout.write(`${id}: ${counts[id]}\n`);
}
