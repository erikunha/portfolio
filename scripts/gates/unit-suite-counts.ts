import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from '@typescript/typescript6';
import { trackedFiles } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';

const REAL_WAIT_TIMEOUT_MS = 10_000;

export const UNIT_COUNT_IDS = [
  'unit/owned-mocks',
  'unit/redis-mocks-without-fake',
  'unit/ai-mock-files',
  'unit/local-fakes',
  'unit/fireevent-files',
  'unit/real-wait-files',
  'unit/query-lines',
  'unit/test-id-lines',
  'unit/class-assertion-lines',
  'unit/reset-modules-files',
] as const;

type UnitCountId = (typeof UNIT_COUNT_IDS)[number];

const UNIT_FILE = /\.test\.tsx?$/;
const NON_UNIT_DIR = /(?:^|\/)tests\/(?:e2e|visual|a11y)\//;
const POLICY_FILE = /^(?:__tests__\/(?:meta|ci)\/|scripts\/__tests__\/).*\.test\.(?:ts|mjs)$/;
const SUPPORT_DIR = /(?:^|\/)tests\/support\//;
const UI_FILE = /\.test\.tsx$|\.dom\.test\.ts$/;

const JSDOM_DIRECTIVE = /@vitest-environment\s+jsdom\b/;
const MOCK_CALL = /^vi\s*\.\s*(?:mock|doMock)$/;
const MOCK_CANDIDATE = /\b(?:mock|doMock)\b/;
const OWNED_MODULE = /^(?:@\/|\.)/;
const AI_MODULE = 'ai';
const REDIS_MODULE = '@/lib/redis/redis';
const FAKE_REDIS_FACTORY = 'fakeRedisModule';
const GLOBAL_STUB =
  /\bstubGlobal\s*\(\s*['"`](?:IntersectionObserver|ResizeObserver|Worker|matchMedia)['"`]\s*,\s*(?!undefined\b)\S/;
const GLOBAL_ASSIGN =
  /\.\s*(?:IntersectionObserver|ResizeObserver|Worker|matchMedia)\s*=(?!=)|defineProperty\s*\([^,]+,\s*['"`](?:IntersectionObserver|ResizeObserver|Worker|matchMedia)['"`]/;
const FIRE_EVENT_IMPORT = /import\s*(?:type\s*)?\{[^}]*\bfireEvent\b[^}]*\}\s*from/;
const RESET_MODULES = /\bvi\s*\.\s*resetModules\s*\(/;
const WAIT_CANDIDATE = /\b(?:setTimeout|waitForTimeout|sleep)\b|\d[\d_]{4,}/;
const TEST_CALL = /^(?:it|test|describe|beforeEach|afterEach|beforeAll|afterAll)\b/;
const WAIT_CALL = /^(?:waitForTimeout|sleep)$/;
const TIMER = 'setTimeout';
const PROMISE_TIMERS = /^(?:node:)?timers\/promises$/;
const PROMISE = 'Promise';
const TIMEOUT = 'timeout';
const QUERY_LINE = /querySelector/;
const TEST_ID_LINE = /TestId|data-testid/;
const CLASS_ASSERTION_LINE = /toHaveClass/;
const REPO_WIDE_QUERY_FILES: ReadonlySet<string> = new Set([
  '__tests__/branch-coverage-gaps.test.tsx',
  'app/(en)/design-system/_components/ComponentNav/component-nav.test.tsx',
  '__tests__/css/css-paint-cost.dom.test.ts',
  '__tests__/helpers/shell.dom.test.ts',
  '__tests__/hire-action-labels.test.tsx',
  '__tests__/identity-keep-tail.test.tsx',
  '__tests__/meta/dom-ts-tests.test.ts',
  'features/reading/reading-views.test.tsx',
  '__tests__/css/signal-color-sentences.test.tsx',
  'features/chrome/ui/skip-to-content.dom.test.ts',
  'content/section-registry.dom.test.ts',
]);

function callsFakeRedis(node: ts.Node): boolean {
  if (ts.isCallExpression(node)) {
    const target = node.expression;
    const name = ts.isPropertyAccessExpression(target) ? target.name : target;
    if (ts.isIdentifier(name) && name.text === FAKE_REDIS_FACTORY) return true;
  }
  return ts.forEachChild(node, (child) => callsFakeRedis(child) || undefined) ?? false;
}

function mockCalls(file: string, text: string): { specifier: string; buildsFakeRedis: boolean }[] {
  if (!MOCK_CANDIDATE.test(text)) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const calls: { specifier: string; buildsFakeRedis: boolean }[] = [];
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && MOCK_CALL.test(node.expression.getText(source))) {
      const first = node.arguments[0];
      const id =
        first && ts.isCallExpression(first) && first.expression.kind === ts.SyntaxKind.ImportKeyword
          ? first.arguments[0]
          : first;
      const factory = node.arguments[1];
      if (id && ts.isStringLiteralLike(id))
        calls.push({ specifier: id.text, buildsFakeRedis: !!factory && callsFakeRedis(factory) });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return calls;
}

export function mockSpecifiers(file: string, text: string): string[] {
  return mockCalls(file, text).map(({ specifier }) => specifier);
}

function slow(value: ts.Node | undefined): boolean {
  return !!value && ts.isNumericLiteral(value) && Number(value.text) >= REAL_WAIT_TIMEOUT_MS;
}

function isWaitCall(node: ts.CallExpression, source: ts.SourceFile, inPromise: boolean): boolean {
  const target = node.expression;
  const name = ts.isPropertyAccessExpression(target) ? target.name : target;
  if (ts.isIdentifier(name) && WAIT_CALL.test(name.text)) return true;
  if (inPromise && ts.isIdentifier(name) && name.text === TIMER) return true;
  return slow(node.arguments.at(-1)) && TEST_CALL.test(target.getText(source));
}

function importedTimers(source: ts.SourceFile): Set<string> {
  const timers = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const module = statement.moduleSpecifier;
    if (!ts.isStringLiteral(module) || !PROMISE_TIMERS.test(module.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) {
      if ((binding.propertyName ?? binding.name).text === TIMER) timers.add(binding.name.text);
    }
  }
  return timers;
}

function hasRealWait(text: string): boolean {
  if (!WAIT_CANDIDATE.test(text)) return false;
  const source = ts.createSourceFile('suite.tsx', text, ts.ScriptTarget.Latest);
  const timers = importedTimers(source);
  function visit(node: ts.Node, inPromise = false): boolean {
    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && timers.has(node.expression.text)) return true;
      if (isWaitCall(node, source, inPromise)) return true;
    }
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(source) === TIMEOUT &&
      slow(node.initializer)
    )
      return true;
    const promise =
      inPromise || (ts.isNewExpression(node) && node.expression.getText(source) === PROMISE);
    return ts.forEachChild(node, (child) => visit(child, promise) || undefined) ?? false;
  }
  return visit(source);
}

function hasLocalFake(text: string): boolean {
  return GLOBAL_STUB.test(text) || GLOBAL_ASSIGN.test(text);
}

function addFileCounts(counts: Record<UnitCountId, number>, file: string, text: string): void {
  const policy = POLICY_FILE.test(file);
  const mocks = mockCalls(file, text);
  const modules = mocks.map(({ specifier }) => specifier);
  const flags: [UnitCountId, boolean][] = [
    ['unit/ai-mock-files', modules.includes(AI_MODULE)],
    ['unit/local-fakes', !SUPPORT_DIR.test(file) && hasLocalFake(text)],
    ['unit/fireevent-files', FIRE_EVENT_IMPORT.test(text)],
    ['unit/real-wait-files', !policy && hasRealWait(text)],
    ['unit/reset-modules-files', RESET_MODULES.test(text)],
  ];
  for (const [id, hit] of flags) if (hit) counts[id] += 1;
  counts['unit/owned-mocks'] += modules.filter(
    (id) => OWNED_MODULE.test(id) && id !== REDIS_MODULE,
  ).length;
  counts['unit/redis-mocks-without-fake'] += mocks.filter(
    ({ specifier, buildsFakeRedis }) => specifier === REDIS_MODULE && !buildsFakeRedis,
  ).length;
  addQueries(counts, file, text);
}

type QueryCounts = Pick<
  Record<UnitCountId, number>,
  'unit/query-lines' | 'unit/test-id-lines' | 'unit/class-assertion-lines'
>;

function addQueries(counts: QueryCounts, file: string, text: string): void {
  if (!POLICY_FILE.test(file) && (UI_FILE.test(file) || JSDOM_DIRECTIVE.test(text))) {
    for (const line of text.split('\n')) {
      if (!REPO_WIDE_QUERY_FILES.has(file) && QUERY_LINE.test(line))
        counts['unit/query-lines'] += 1;
      if (TEST_ID_LINE.test(line)) counts['unit/test-id-lines'] += 1;
      if (CLASS_ASSERTION_LINE.test(line)) counts['unit/class-assertion-lines'] += 1;
    }
  }
}

export function unitQueryCountsByFolder(root: string): Record<string, QueryCounts> {
  const folders: Record<string, QueryCounts> = {};
  for (const file of trackedFiles([], { cwd: root })) {
    if (!UNIT_FILE.test(file) || NON_UNIT_DIR.test(file)) continue;
    const folder = dirname(file);
    const counts = folders[folder] ?? {
      'unit/query-lines': 0,
      'unit/test-id-lines': 0,
      'unit/class-assertion-lines': 0,
    };
    addQueries(counts, file, readFileSync(join(root, file), 'utf8'));
    if (Object.values(counts).some(Boolean)) folders[folder] = counts;
  }
  return folders;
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
