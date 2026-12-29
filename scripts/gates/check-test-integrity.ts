#!/usr/bin/env tsx
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type TypeScript from '@typescript/typescript6';
import { isMain } from '../lib/is-main';
import { listFiles } from '../lib/walk';

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;

export type ViolationKind =
  'fixed-wait' | 'focused' | 'no-assertion' | 'skip-without-reason' | 'source-grep';
export type Violation = { file: string; line: number; kind: ViolationKind };
export type ScanResult = { files: number; violations: Violation[] };

const TEST_FILE = /\.(test|spec|e2e)\.[cm]?[jt]sx?$/;
const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  'coverage',
  'dist',
  '.claude',
  '.git',
  '.worktrees',
  '.stryker-tmp',
  'playwright-report',
  'test-results',
]);

const TEST_ROOTS = new Set(['test', 'it']);
const SUITE_ROOTS = new Set(['describe', 'suite']);
const SUITE_MEMBERS = new Set(['describe', 'serial', 'parallel']);
const SUITE_KEYWORDS = new Set(['describe', 'suite']);
const DECLARATION_MODIFIERS = new Set([
  'only',
  'skip',
  'fixme',
  'fail',
  'fails',
  'concurrent',
  'sequential',
  'each',
  'for',
  'skipIf',
  'runIf',
  'todo',
]);
const FOCUS_MODIFIER = 'only';
const SKIP_MODIFIERS = new Set(['skip', 'fixme']);
const CALL_ASSERTION_ROOTS = new Set(['assert', 'assertType']);
const MATCHER_ROOTS = new Set(['expect', 'expectTypeOf']);
const NON_MATCHER_MEMBERS = new Set([
  'not',
  'resolves',
  'rejects',
  'poll',
  'soft',
  'element',
  'any',
  'anything',
  'objectContaining',
  'arrayContaining',
  'stringContaining',
  'stringMatching',
  'closeTo',
  'extend',
  'addEqualityTesters',
  'addSnapshotSerializer',
  'getState',
  'setState',
]);
const SNAPSHOT_MATCHERS = new Set([
  'toMatchSnapshot',
  'toMatchInlineSnapshot',
  'toMatchFileSnapshot',
  'toHaveScreenshot',
]);
const ROOT_SKIP_DIRS = new Set(['out', 'build']);
const TEST_DIRS = new Set(['__tests__', 'tests']);
const ANY_SCRIPT = /\.[cm]?[jt]sx?$/;
const TYPE_DECL = /\.d\.ts$/;
const SOURCE_HINT = /readFileSync|readFile\(/;
const TARGETS_APP_SOURCE =
  /['"`](?:[^'"`]*\/)?(app|components|lib|scripts|features|evals)(\/|['"`])/;
const ALLOW_TAG = /behavioral-test-allow:/;
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;
const IMPORT_LINE = /^\s*import\b/;
const CALL_LOOKAHEAD_LINES = 3;
const STRING_LITERAL = /(['"`])(?:\\.|(?!\1).)*?\1/g;
const LINE_COMMENT = /\/\/.*$/;
const SYNC_READ = 'readFileSync';
const ASYNC_READ = 'readFile';
const PROMISIFY = 'promisify';
const UNNAMED_SOURCE = 'source.test.ts';
const MODULE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js'];
const ALIAS_PREFIX = '@/';
const RELATIVE_PREFIX = '.';
const REASON_ARGUMENT_INDEX = 1;
const MIN_TITLE_AND_BODY_ARGUMENTS = 2;
const DEFAULT_EXPORT = 'default';
const TIMER_NAME = 'setTimeout';
const TIMER_HOSTS = new Set(['window', 'globalThis', 'self']);
const PROMISE_NAME = 'Promise';
const TIMER_DELAY_INDEX = 1;
const NODE_KEY_SEPARATOR = '\0';

type FunctionLike =
  TypeScript.ArrowFunction | TypeScript.FunctionExpression | TypeScript.FunctionDeclaration;
type NameSet = Pick<ReadonlySet<string>, 'has'>;

function isFunctionLike(node: TypeScript.Node | undefined): node is FunctionLike {
  return (
    node !== undefined &&
    (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))
  );
}

type TransparentWrapper =
  | TypeScript.AsExpression
  | TypeScript.NonNullExpression
  | TypeScript.ParenthesizedExpression
  | TypeScript.SatisfiesExpression
  | TypeScript.TypeAssertion;

function isTransparentWrapper(node: TypeScript.Node): node is TransparentWrapper {
  return (
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node)
  );
}

function memberChain(expression: TypeScript.Expression): string[] {
  if (ts.isIdentifier(expression)) return [expression.text];
  if (ts.isPropertyAccessExpression(expression)) {
    return [...memberChain(expression.expression), expression.name.text];
  }
  if (ts.isElementAccessExpression(expression)) {
    const key = expression.argumentExpression;
    if (ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key)) {
      return [...memberChain(expression.expression), key.text];
    }
    return [];
  }
  if (isTransparentWrapper(expression)) return memberChain(expression.expression);
  if (ts.isCallExpression(expression)) return memberChain(expression.expression);
  if (ts.isTaggedTemplateExpression(expression)) return memberChain(expression.tag);
  return [];
}

function isAssertionCall(chain: string[]): boolean {
  const [root] = chain;
  const last = chain[chain.length - 1];
  if (last !== undefined && SNAPSHOT_MATCHERS.has(last)) return true;
  if (root === undefined) return false;
  if (CALL_ASSERTION_ROOTS.has(root)) return true;
  return (
    MATCHER_ROOTS.has(root) &&
    chain.length > 1 &&
    last !== undefined &&
    !NON_MATCHER_MEMBERS.has(last)
  );
}

function isNumericTimerCall(call: TypeScript.CallExpression): boolean {
  const chain = memberChain(call.expression);
  const [first] = chain;
  const isTimer =
    (chain.length === 1 && first === TIMER_NAME) ||
    (chain.length === 2 &&
      first !== undefined &&
      TIMER_HOSTS.has(first) &&
      chain[1] === TIMER_NAME);
  const delay = call.arguments[TIMER_DELAY_INDEX];
  return isTimer && delay !== undefined && ts.isNumericLiteral(delay);
}

function isFixedWait(node: TypeScript.AwaitExpression): boolean {
  const awaited = node.expression;
  if (!ts.isNewExpression(awaited)) return false;
  if (!ts.isIdentifier(awaited.expression) || awaited.expression.text !== PROMISE_NAME)
    return false;
  return collectCalls(awaited).some(isNumericTimerCall);
}

function collectCalls(node: TypeScript.Node): TypeScript.CallExpression[] {
  const calls: TypeScript.CallExpression[] = [];
  const visit = (child: TypeScript.Node) => {
    if (ts.isCallExpression(child)) calls.push(child);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return calls;
}

function boundFunctionIdentifier(node: TypeScript.Node): TypeScript.Identifier | undefined {
  if (ts.isFunctionDeclaration(node)) return node.name;
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer !== undefined &&
    isFunctionLike(node.initializer)
  ) {
    return node.name;
  }
  return undefined;
}

function collectLiveCalls(root: TypeScript.Node): TypeScript.CallExpression[] {
  const referenced = new Set<string>();
  const markReferences = (node: TypeScript.Node) => {
    if (ts.isIdentifier(node)) referenced.add(node.text);
    const binding = boundFunctionIdentifier(node);
    ts.forEachChild(node, (child) => {
      if (child !== binding) markReferences(child);
    });
  };
  markReferences(root);
  const calls: TypeScript.CallExpression[] = [];
  const visit = (node: TypeScript.Node) => {
    const bound = boundFunctionIdentifier(node)?.text;
    if (bound !== undefined && !referenced.has(bound)) return;
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  if (ts.isCallExpression(root)) calls.push(root);
  ts.forEachChild(root, visit);
  return calls;
}

function collectLocalFunctions(sourceFile: TypeScript.SourceFile): Map<string, FunctionLike> {
  const functions = new Map<string, FunctionLike>();
  const visit = (node: TypeScript.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
      functions.set(node.name.text, node);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      (node.initializer === undefined ? false : isFunctionLike(node.initializer))
    ) {
      functions.set(node.name.text, node.initializer as FunctionLike);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return functions;
}

function findAssertingHelpers(functions: Map<string, FunctionLike>, imported: NameSet): NameSet {
  const asserting = new Set<string>();
  const known: NameSet = { has: (name) => asserting.has(name) || imported.has(name) };
  let grew = true;
  while (grew) {
    grew = false;
    for (const [name, fn] of functions) {
      if (asserting.has(name)) continue;
      if (containsAssertion(fn, known)) {
        asserting.add(name);
        grew = true;
      }
    }
  }
  return known;
}

function containsAssertion(node: TypeScript.Node, assertingHelpers: NameSet): boolean {
  const chains = collectLiveCalls(node).map((call) => memberChain(call.expression));
  if (chains.some(isAssertionCall)) return true;
  return chains.some(([callee]) => callee !== undefined && assertingHelpers.has(callee));
}

type Declaration = { isSuite: boolean; modifiers: string[] };

function describeDeclaration(chain: string[]): Declaration | undefined {
  const [root, ...members] = chain;
  if (root === undefined) return undefined;
  const isSuiteRoot = SUITE_ROOTS.has(root);
  if (!isSuiteRoot && !TEST_ROOTS.has(root)) return undefined;
  const modifiers = members.filter((m) => DECLARATION_MODIFIERS.has(m));
  const structure = members.filter((m) => !DECLARATION_MODIFIERS.has(m));
  if (structure.some((m) => !SUITE_MEMBERS.has(m))) return undefined;
  const isSuite = isSuiteRoot || structure.some((m) => SUITE_KEYWORDS.has(m));
  return { isSuite, modifiers };
}

function isTitleAndBodyForm(call: TypeScript.CallExpression): boolean {
  const [first] = call.arguments;
  const last = call.arguments[call.arguments.length - 1];
  if (call.arguments.length < MIN_TITLE_AND_BODY_ARGUMENTS) return false;
  if (isFunctionLike(last)) return true;
  return (
    last !== undefined &&
    ts.isIdentifier(last) &&
    first !== undefined &&
    (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))
  );
}

function resolveBody(
  call: TypeScript.CallExpression,
  functions: Map<string, FunctionLike>,
): TypeScript.Node | undefined {
  const last = call.arguments[call.arguments.length - 1];
  if (isFunctionLike(last)) return last;
  if (last !== undefined && ts.isIdentifier(last)) return functions.get(last.text);
  return undefined;
}

function hasReason(call: TypeScript.CallExpression): boolean {
  const reason = call.arguments[REASON_ARGUMENT_INDEX];
  if (reason === undefined) return false;
  if (ts.isStringLiteral(reason) || ts.isNoSubstitutionTemplateLiteral(reason)) {
    return reason.text.trim() !== '';
  }
  return true;
}

function parse(source: string, file: string): TypeScript.SourceFile {
  const options = {
    languageVersion: ts.ScriptTarget.Latest,
    jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
  };
  return ts.createSourceFile(file, source, options);
}

export function findViolations(
  source: string,
  file: string,
  importedAssertingHelpers: NameSet = new Set(),
): Violation[] {
  return [
    ...inspectSourceFile(parse(source, file), file, importedAssertingHelpers),
    ...findSourceGrepViolations(source, file),
  ];
}

function inspectSourceFile(
  sourceFile: TypeScript.SourceFile,
  file: string,
  importedAssertingHelpers: NameSet,
  functions = collectLocalFunctions(sourceFile),
): Violation[] {
  const assertingHelpers = findAssertingHelpers(functions, importedAssertingHelpers);
  const found = new Map<string, Violation>();

  const report = (node: TypeScript.Node, kind: ViolationKind) => {
    const start = node.getStart(sourceFile);
    const { line } = sourceFile.getLineAndCharacterOfPosition(start);
    found.set(`${kind}:${start}`, { file, line: line + 1, kind });
  };

  const inspect = (call: TypeScript.CallExpression) => {
    const declaration = describeDeclaration(memberChain(call.expression));
    if (declaration === undefined) return;
    const { isSuite, modifiers } = declaration;
    const titleAndBody = isTitleAndBodyForm(call);
    if (modifiers.includes(FOCUS_MODIFIER)) report(call, 'focused');
    const skipped = modifiers.some((m) => SKIP_MODIFIERS.has(m));
    if (skipped && (titleAndBody || !hasReason(call))) report(call, 'skip-without-reason');
    if (isSuite || skipped || !titleAndBody) return;
    const body = resolveBody(call, functions);
    if (body !== undefined && !containsAssertion(body, assertingHelpers)) {
      report(call, 'no-assertion');
    }
  };

  const lines = sourceFile.text.split('\n');
  const visit = (node: TypeScript.Node) => {
    if (ts.isCallExpression(node)) inspect(node);
    if (ts.isAwaitExpression(node) && isFixedWait(node)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      if (!isAllowTagged(lines, line)) report(node, 'fixed-wait');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return [...found.values()];
}

function collectTestFiles(dir: string): string[] {
  return listFiles(dir, { include: TEST_FILE, skipDirs: SKIP_DIRS }).map((rel) => join(dir, rel));
}

function isTestCode(rel: string): boolean {
  const segments = rel.split(sep);
  const name = segments[segments.length - 1] ?? '';
  if (ROOT_SKIP_DIRS.has(segments[0] ?? '')) return false;
  if (TYPE_DECL.test(name)) return false;
  const insideTestDir = segments.slice(0, -1).some((segment) => TEST_DIRS.has(segment));
  return insideTestDir ? ANY_SCRIPT.test(name) : TEST_FILE.test(name);
}

function collectTestCodeFiles(dir: string): string[] {
  return listFiles(dir, { include: ANY_SCRIPT, skipDirs: SKIP_DIRS })
    .filter(isTestCode)
    .map((rel) => join(dir, rel));
}

function parenBalance(line: string): number {
  const code = line.replace(STRING_LITERAL, '').replace(LINE_COMMENT, '');
  return (code.match(/\(/g) ?? []).length - (code.match(/\)/g) ?? []).length;
}

function callText(lines: string[], index: number): string {
  let text = lines[index] ?? '';
  let depth = parenBalance(text);
  for (let i = index + 1; depth > 0 && i <= index + CALL_LOOKAHEAD_LINES; i++) {
    const next = lines[i] ?? '';
    text += ` ${next}`;
    depth += parenBalance(next);
  }
  return text;
}

function isAllowTagged(lines: string[], index: number): boolean {
  if (ALLOW_TAG.test(lines[index] ?? '')) return true;
  for (let i = index - 1; i >= 0 && COMMENT_LINE.test(lines[i] ?? ''); i--) {
    if (ALLOW_TAG.test(lines[i] ?? '')) return true;
  }
  return false;
}

const escapeForRegExp = (name: string) => name.replace(/[$\\^*+?.()|[\]{}]/g, '\\$&');

function readsAFile(node: TypeScript.Node): boolean {
  if (ts.isIdentifier(node) && node.text === SYNC_READ) return true;
  if (ts.isCallExpression(node) && memberChain(node.expression).at(-1) === ASYNC_READ) return true;
  return ts.forEachChild(node, (child) => readsAFile(child) || undefined) ?? false;
}

function isReadReference(node: TypeScript.Expression): boolean {
  if (isTransparentWrapper(node)) return isReadReference(node.expression);
  if (ts.isCallExpression(node)) {
    const [target] = node.arguments;
    const promisified = memberChain(node.expression).at(-1) === PROMISIFY;
    return promisified && target !== undefined && isReadReference(target);
  }
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return false;
  const last = memberChain(node).at(-1);
  return last === SYNC_READ || last === ASYNC_READ;
}

type NamedValue = { name: string; value: TypeScript.Expression | TypeScript.FunctionDeclaration };

function unwrapped(node: TypeScript.Expression): TypeScript.Expression {
  return isTransparentWrapper(node) ? unwrapped(node.expression) : node;
}

function namedValueOf(node: TypeScript.Node): NamedValue | undefined {
  if (ts.isVariableDeclaration(node)) {
    const { name, initializer } = node;
    if (!ts.isIdentifier(name) || initializer === undefined) return undefined;
    return { name: name.text, value: unwrapped(initializer) };
  }
  if (!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node)) return undefined;
  return node.name === undefined ? undefined : { name: node.name.text, value: node };
}

const readsDirectly = ({ value }: NamedValue): boolean =>
  isFunctionLike(value) ? readsAFile(value) : isReadReference(value);

function callsOrPasses(node: TypeScript.Node, readers: ReadonlySet<string>): boolean {
  if (ts.isCallExpression(node)) {
    const parts = [node.expression, ...node.arguments];
    if (parts.some((part) => ts.isIdentifier(part) && readers.has(part.text))) return true;
  }
  return ts.forEachChild(node, (child) => callsOrPasses(child, readers) || undefined) ?? false;
}

export function readerAliasesIn(
  source: string,
  file = UNNAMED_SOURCE,
  parsed?: TypeScript.SourceFile,
): string[] {
  if (!source.includes(ASYNC_READ)) return [];
  const named: NamedValue[] = [];
  const visit = (node: TypeScript.Node): void => {
    const found = namedValueOf(node);
    if (found !== undefined) named.push(found);
    ts.forEachChild(node, visit);
  };
  visit(parsed ?? parse(source, file));
  const readers = new Set(named.filter(readsDirectly).map(({ name }) => name));
  let known: number;
  do {
    known = readers.size;
    for (const { name, value } of named) {
      if (isFunctionLike(value) && callsOrPasses(value, readers)) readers.add(name);
    }
  } while (readers.size > known);
  return [...readers];
}

function readHintFor(source: string, file: string, parsed?: TypeScript.SourceFile): RegExp {
  const aliases = readerAliasesIn(source, file, parsed);
  if (aliases.length === 0) return SOURCE_HINT;
  const alternation = aliases.map(escapeForRegExp).join('|');
  return new RegExp(`${SOURCE_HINT.source}|(?<![\\w$])(?:${alternation})\\(`);
}

function findSourceGrepViolations(
  source: string,
  file: string,
  parsed?: TypeScript.SourceFile,
): Violation[] {
  const lines = source.split('\n');
  const sourceHint = readHintFor(source, file, parsed);
  const found: Violation[] = [];
  lines.forEach((line, i) => {
    if (!sourceHint.test(line)) return;
    if (IMPORT_LINE.test(line)) return;
    if (!TARGETS_APP_SOURCE.test(callText(lines, i))) return;
    if (isAllowTagged(lines, i)) return;
    found.push({ file, line: i + 1, kind: 'source-grep' });
  });
  return found;
}

function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

function resolveModule(root: string, fromFile: string, specifier: string): string | undefined {
  let base: string;
  if (specifier.startsWith(RELATIVE_PREFIX)) base = resolve(dirname(fromFile), specifier);
  else if (specifier.startsWith(ALIAS_PREFIX)) {
    base = resolve(root, specifier.slice(ALIAS_PREFIX.length));
  } else return undefined;
  const candidates = [
    base,
    ...MODULE_EXTENSIONS.map((ext) => `${base}${ext}`),
    ...MODULE_EXTENSIONS.map((ext) => join(base, `index${ext}`)),
  ];
  return candidates.find(isFile);
}

type ImportBinding = { target: string; imported: string };
type ExportEntry = { local: string } | ImportBinding;
type ModuleInfo = {
  sourceFile: TypeScript.SourceFile;
  functions: Map<string, FunctionLike>;
  imports: Map<string, ImportBinding>;
  exports: Map<string, ExportEntry>;
  stars: string[];
};
type HelperRef = { key: string; file: string; fn: FunctionLike };
type HelperNode = { direct: boolean; deps: HelperRef[] };

function hasDefaultModifier(node: TypeScript.FunctionDeclaration): boolean {
  return ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ?? false;
}

type TargetOf = (specifier: TypeScript.Expression | undefined) => string | undefined;

function recordImport(
  info: ModuleInfo,
  statement: TypeScript.ImportDeclaration,
  targetOf: TargetOf,
): void {
  const target = targetOf(statement.moduleSpecifier);
  const clause = statement.importClause;
  if (target === undefined || clause === undefined) return;
  if (clause.name !== undefined) {
    info.imports.set(clause.name.text, { target, imported: DEFAULT_EXPORT });
  }
  const named = clause.namedBindings;
  if (named === undefined || !ts.isNamedImports(named)) return;
  for (const element of named.elements) {
    info.imports.set(element.name.text, {
      target,
      imported: (element.propertyName ?? element.name).text,
    });
  }
}

function recordExportDeclaration(
  info: ModuleInfo,
  statement: TypeScript.ExportDeclaration,
  targetOf: TargetOf,
): void {
  const target = targetOf(statement.moduleSpecifier);
  const clause = statement.exportClause;
  if (clause === undefined) {
    if (target !== undefined) info.stars.push(target);
    return;
  }
  if (!ts.isNamedExports(clause)) return;
  for (const element of clause.elements) {
    const name = (element.propertyName ?? element.name).text;
    if (statement.moduleSpecifier === undefined) {
      info.exports.set(element.name.text, { local: name });
    } else if (target !== undefined) {
      info.exports.set(element.name.text, { target, imported: name });
    }
  }
}

function recordDefaultExpression(info: ModuleInfo, expression: TypeScript.Expression): void {
  if (isFunctionLike(expression)) info.functions.set(DEFAULT_EXPORT, expression);
  else if (ts.isIdentifier(expression)) {
    info.exports.set(DEFAULT_EXPORT, { local: expression.text });
  }
}

function recordDefaultFunction(info: ModuleInfo, statement: TypeScript.FunctionDeclaration): void {
  if (statement.name === undefined) info.functions.set(DEFAULT_EXPORT, statement);
  else info.exports.set(DEFAULT_EXPORT, { local: statement.name.text });
}

function readModule(root: string, file: string): ModuleInfo {
  const sourceFile = parse(readFileSync(file, 'utf8'), file);
  const info: ModuleInfo = {
    sourceFile,
    functions: collectLocalFunctions(sourceFile),
    imports: new Map(),
    exports: new Map(),
    stars: [],
  };
  const targetOf: TargetOf = (specifier) =>
    specifier !== undefined && ts.isStringLiteral(specifier)
      ? resolveModule(root, file, specifier.text)
      : undefined;

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) recordImport(info, statement, targetOf);
    else if (ts.isExportDeclaration(statement)) recordExportDeclaration(info, statement, targetOf);
    else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      recordDefaultExpression(info, statement.expression);
    } else if (ts.isFunctionDeclaration(statement) && hasDefaultModifier(statement)) {
      recordDefaultFunction(info, statement);
    }
  }
  return info;
}

interface ResolverState {
  root: string;
  modules: Map<string, ModuleInfo>;
  nodes: Map<string, HelperNode>;
  verdicts: Map<string, boolean>;
}

function moduleOf(state: ResolverState, file: string): ModuleInfo {
  const cached = state.modules.get(file);
  if (cached !== undefined) return cached;
  const module = readModule(state.root, file);
  state.modules.set(file, module);
  return module;
}

function functionRef(state: ResolverState, file: string, name: string): HelperRef[] {
  const fn = moduleOf(state, file).functions.get(name);
  return fn === undefined ? [] : [{ key: `${file}${NODE_KEY_SEPARATOR}${name}`, file, fn }];
}

function resolveLocal(
  state: ResolverState,
  file: string,
  name: string,
  seen: Set<string>,
): HelperRef[] {
  const local = functionRef(state, file, name);
  if (local.length > 0) return local;
  const binding = moduleOf(state, file).imports.get(name);
  return binding === undefined ? [] : resolveExport(state, binding.target, binding.imported, seen);
}

function resolveExport(
  state: ResolverState,
  file: string,
  name: string,
  seen: Set<string>,
): HelperRef[] {
  const visit = `${file}${NODE_KEY_SEPARATOR}${name}`;
  if (seen.has(visit)) return [];
  seen.add(visit);
  const module = moduleOf(state, file);
  const entry = module.exports.get(name);
  if (entry !== undefined) {
    return 'target' in entry
      ? resolveExport(state, entry.target, entry.imported, seen)
      : resolveLocal(state, file, entry.local, seen);
  }
  const direct = functionRef(state, file, name);
  if (direct.length > 0 || name === DEFAULT_EXPORT) return direct;
  return module.stars.flatMap((star) => resolveExport(state, star, name, seen));
}

function nodeOf(state: ResolverState, ref: HelperRef): HelperNode {
  const cached = state.nodes.get(ref.key);
  if (cached !== undefined) return cached;
  const chains = collectLiveCalls(ref.fn).map((call) => memberChain(call.expression));
  const direct = chains.some(isAssertionCall);
  const deps = new Map<string, HelperRef>();
  for (const [callee] of direct ? [] : chains) {
    if (callee === undefined) continue;
    for (const dep of resolveLocal(state, ref.file, callee, new Set())) deps.set(dep.key, dep);
  }
  const node = { direct, deps: [...deps.values()] };
  state.nodes.set(ref.key, node);
  return node;
}

function collectReachable(state: ResolverState, ref: HelperRef): Map<string, HelperNode> {
  const reachable = new Map<string, HelperNode>();
  const pending = [ref];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (reachable.has(next.key) || state.verdicts.has(next.key)) continue;
    const node = nodeOf(state, next);
    reachable.set(next.key, node);
    pending.push(...node.deps);
  }
  return reachable;
}

function assertingKeys(state: ResolverState, reachable: Map<string, HelperNode>): Set<string> {
  const asserting = new Set<string>();
  for (const [key, node] of reachable) if (node.direct) asserting.add(key);
  const isKnown = (dep: HelperRef) =>
    asserting.has(dep.key) || state.verdicts.get(dep.key) === true;
  let grew = true;
  while (grew) {
    grew = false;
    for (const [key, node] of reachable) {
      if (asserting.has(key) || !node.deps.some(isKnown)) continue;
      asserting.add(key);
      grew = true;
    }
  }
  return asserting;
}

function isAsserting(state: ResolverState, ref: HelperRef): boolean {
  const known = state.verdicts.get(ref.key);
  if (known !== undefined) return known;
  const reachable = collectReachable(state, ref);
  const asserting = assertingKeys(state, reachable);
  for (const key of reachable.keys()) state.verdicts.set(key, asserting.has(key));
  return asserting.has(ref.key);
}

function createImportedHelperResolver(root: string) {
  const state: ResolverState = { root, modules: new Map(), nodes: new Map(), verdicts: new Map() };

  const isAssertingImport = (binding: ImportBinding): boolean =>
    resolveExport(state, binding.target, binding.imported, new Set()).some((ref) =>
      isAsserting(state, ref),
    );
  const importedAssertingBindings = ({ imports }: ModuleInfo): NameSet => ({
    has: (local) => {
      const binding = imports.get(local);
      return binding !== undefined && isAssertingImport(binding);
    },
  });

  return {
    testModuleOf: (file: string) => state.modules.get(file) ?? readModule(root, file),
    importedAssertingBindings,
  };
}

export function scanRoot(root: string): ScanResult {
  const files = collectTestFiles(root).sort();
  const resolver = createImportedHelperResolver(root);
  const parsedReaders = new Map<string, TypeScript.SourceFile>();
  const violations = files.flatMap((full) => {
    const module = resolver.testModuleOf(full);
    if (module.sourceFile.text.includes(ASYNC_READ)) parsedReaders.set(full, module.sourceFile);
    return inspectSourceFile(
      module.sourceFile,
      relative(root, full),
      resolver.importedAssertingBindings(module),
      module.functions,
    );
  });
  const sourceGrep = collectTestCodeFiles(root).flatMap((full) => {
    const parsed = parsedReaders.get(full);
    const source = parsed?.text ?? readFileSync(full, 'utf8');
    return findSourceGrepViolations(source, relative(root, full), parsed);
  });
  return { files: files.length, violations: [...violations, ...sourceGrep] };
}

const ADVICE: Record<ViolationKind, string> = {
  'fixed-wait':
    'a fixed real-time wait is flaky under load; wait for the condition with vi.waitFor, use fake timers, or tag the wait with behavioral-test-allow: and a reason',
  'source-grep':
    'a test that reads application source asserts text, not behavior; exercise the code, or tag the read with behavioral-test-allow: and a reason',
  focused: 'a focused test silently skips every other test in the run; remove the .only',
  'no-assertion':
    'a test body with no expect or assert passes whatever the code does; assert the behavior it protects',
  'skip-without-reason':
    'a skip must say why: use test.skip(condition, "reason") inside the body, or delete the test',
};

function main() {
  const root = resolve(process.argv[2] ?? process.cwd());
  const { files, violations } = scanRoot(root);
  if (violations.length > 0) {
    console.error('\n[check-test-integrity] test files with integrity violations:');
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  ${v.kind}: ${ADVICE[v.kind]}`);
    }
    process.exit(1);
  }
  console.log(`[check-test-integrity] OK: ${files} test files checked.`);
}

if (isMain(import.meta.url)) main();
