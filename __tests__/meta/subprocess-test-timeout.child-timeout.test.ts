import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';
import { listFiles } from '@/scripts/lib/walk';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const ROOTS = ['__tests__', 'scripts/__tests__', 'lib', 'components', 'features'];
const SKIP_DIRS: ReadonlySet<string> = new Set(['node_modules', 'fixtures']);
const TEST_FILE = /\.test\.(ts|tsx|mjs)$/;
const CHILD_PROCESS_MODULES = new Set(['node:child_process', 'child_process']);
const SPAWN_APIS = new Set(['execFileSync', 'execSync', 'spawnSync', 'spawn', 'execFile', 'exec']);
const GIT_MODULE = /(^|\/)scripts\/lib\/git$/;
const WALK_CALLS = new Set(['readdirSync', 'listFiles', 'globSync']);
const AST_MODULE = '@typescript/typescript6';
const TEST_ROOTS = new Set(['it', 'test']);
const SUITE_MEMBER = 'describe';
const SUITE_ROOT = 'describe';
const TIMEOUT_PROPERTY = 'timeout';
const TIMEOUT_CONSTANT = /(^|_)(TIMEOUT|MS)(_|$)/;
const SET_CONFIG = 'setConfig';

function visit(node: ts.Node, callback: (child: ts.Node) => void): void {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
}

interface HeavyNames {
  spawns: Set<string>;
  walks: Set<string>;
  parsers: Set<string>;
}

function heavyNames(source: ts.SourceFile): HeavyNames {
  const spawns = new Set<string>();
  const walks = new Set(WALK_CALLS);
  const parsers = new Set<string>();
  visit(source, (node) => {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteralLike(node.moduleSpecifier)) return;
    const specifier = node.moduleSpecifier.text;
    const clause = node.importClause;
    if (specifier === AST_MODULE && clause?.name !== undefined) parsers.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings === undefined) return;
    if (ts.isNamespaceImport(bindings)) {
      if (GIT_MODULE.test(specifier)) spawns.add(bindings.name.text);
      if (specifier === AST_MODULE) parsers.add(bindings.name.text);
      return;
    }
    for (const element of bindings.elements) {
      const original = (element.propertyName ?? element.name).text;
      if (GIT_MODULE.test(specifier)) spawns.add(element.name.text);
      if (CHILD_PROCESS_MODULES.has(specifier) && SPAWN_APIS.has(original)) {
        spawns.add(element.name.text);
      }
    }
  });
  return { spawns, walks, parsers };
}

function declaredBodies(source: ts.SourceFile): Map<string, ts.Node[]> {
  const bodies = new Map<string, ts.Node[]>();
  const add = (name: string, body: ts.Node) =>
    bodies.set(name, [...(bodies.get(name) ?? []), body]);
  visit(source, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined && node.body !== undefined) {
      add(node.name.text, node.body);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      add(node.name.text, node.initializer.body);
    }
  });
  return bodies;
}

function referencedNames(node: ts.Node): Set<string> {
  const names = new Set<string>();
  visit(node, (child) => {
    if (ts.isCallExpression(child) && ts.isIdentifier(child.expression)) {
      names.add(child.expression.text);
    }
    if (ts.isPropertyAccessExpression(child) && ts.isIdentifier(child.expression)) {
      names.add(child.expression.text);
    }
  });
  return names;
}

function reachableNames(node: ts.Node, bodies: ReadonlyMap<string, ts.Node[]>): Set<string> {
  const seen = new Set<string>();
  const pending = [...referencedNames(node)];
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (seen.has(name)) continue;
    seen.add(name);
    for (const body of bodies.get(name) ?? []) pending.push(...referencedNames(body));
  }
  return seen;
}

// A spawn or a git listing is slow on its own. A directory walk is slow only
// when every file it finds is then parsed, which is a repository-wide AST scan.
function reachesHeavyWork(
  node: ts.Node,
  heavy: HeavyNames,
  bodies: ReadonlyMap<string, ts.Node[]>,
): boolean {
  const reached = reachableNames(node, bodies);
  const any = (names: ReadonlySet<string>) => [...reached].some((name) => names.has(name));
  return any(heavy.spawns) || (any(heavy.walks) && any(heavy.parsers));
}

function calleeChain(call: ts.CallExpression): { root: string | undefined; members: string[] } {
  const members: string[] = [];
  let callee: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(callee)) {
    members.push(callee.name.text);
    callee = callee.expression;
  }
  return { root: ts.isIdentifier(callee) ? callee.text : undefined, members };
}

function isTestCall(call: ts.CallExpression): boolean {
  const { root, members } = calleeChain(call);
  return root !== undefined && TEST_ROOTS.has(root) && !members.includes(SUITE_MEMBER);
}

function isSuiteCall(call: ts.CallExpression): boolean {
  return calleeChain(call).root === SUITE_ROOT;
}

function declaresVitestTimeout(call: ts.CallExpression): boolean {
  return call.arguments.some((argument) => {
    if (ts.isNumericLiteral(argument)) return true;
    if (ts.isIdentifier(argument)) return TIMEOUT_CONSTANT.test(argument.text);
    if (ts.isBinaryExpression(argument)) return TIMEOUT_CONSTANT.test(argument.getText());
    return (
      ts.isObjectLiteralExpression(argument) &&
      argument.properties.some(
        (property) => property.name !== undefined && property.name.getText() === TIMEOUT_PROPERTY,
      )
    );
  });
}

function setsGlobalTimeout(source: ts.SourceFile): boolean {
  let found = false;
  visit(source, (node) => {
    if (ts.isCallExpression(node) && calleeChain(node).members.includes(SET_CONFIG)) found = true;
  });
  return found;
}

function coveredByVitest(call: ts.CallExpression): boolean {
  for (let node: ts.Node | undefined = call; node !== undefined; node = node.parent) {
    if (
      ts.isCallExpression(node) &&
      (isTestCall(node) || isSuiteCall(node)) &&
      declaresVitestTimeout(node)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Tests that reach a child process, a git listing or a repository-wide AST scan, and that
 * no vitest timeout covers. A `timeout` option on the spawn call bounds the
 * child, not the test: vitest still kills the test at its 5 s default.
 */
function uncoveredHeavyTests(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  if (setsGlobalTimeout(source)) return [];
  const heavy = heavyNames(source);
  const bodies = declaredBodies(source);
  const flagged: string[] = [];
  visit(source, (node) => {
    if (!ts.isCallExpression(node) || !isTestCall(node) || coveredByVitest(node)) return;
    if (!reachesHeavyWork(node, heavy, bodies)) return;
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    flagged.push(`${file}:${line}`);
  });
  return flagged;
}

function repositoryOffenders(): string[] {
  const files = new Set<string>();
  for (const root of ROOTS) {
    for (const path of listFiles(join(process.cwd(), root), {
      include: TEST_FILE,
      skipDirs: SKIP_DIRS,
    })) {
      files.add(`${root}/${path}`);
    }
  }
  return [...files]
    .sort()
    .flatMap((path) => uncoveredHeavyTests(path, readFileSync(join(process.cwd(), path), 'utf8')));
}

const SPAWN_IMPORT = "import { execFileSync } from 'node:child_process';\n";
const GIT_IMPORT = "import { trackedFiles } from '../../scripts/lib/git';\n";
const SCAN_TIMEOUT_MS = 60_000;

describe('a vitest timeout, not a child timeout, bounds a test that spawns or scans', () => {
  it('flags a spawning test whose only timeout is the child option', () => {
    const text = `${SPAWN_IMPORT}it('lists', () => { execFileSync('pnpm', ['x'], { timeout: 120_000 }); });`;
    expect(uncoveredHeavyTests('a.test.ts', text)).toEqual(['a.test.ts:2']);
  });

  it('flags a test that reaches the spawn through a local helper', () => {
    const text = `${SPAWN_IMPORT}function list() { return execFileSync('pnpm', ['x'], { timeout: 1 }); }\nit('lists', () => { list(); });`;
    expect(uncoveredHeavyTests('a.test.ts', text)).toEqual(['a.test.ts:3']);
  });

  it('flags a test that lists tracked files, or walks and parses a directory, through a helper', () => {
    const git = `${GIT_IMPORT}const all = () => trackedFiles();\nit('scans', () => { all(); });`;
    expect(uncoveredHeavyTests('a.test.ts', git)).toEqual(['a.test.ts:3']);
    const scan = `import ts from '@typescript/typescript6';\nfunction all() { return readdirSync('tests').map((f) => ts.createSourceFile(f, '', 99)); }\nit('walks', () => { all(); });`;
    expect(uncoveredHeavyTests('a.test.ts', scan)).toEqual(['a.test.ts:3']);
    const walkOnly =
      "function all() { return readdirSync('tests'); }\nit('walks', () => { all(); });";
    expect(uncoveredHeavyTests('a.test.ts', walkOnly)).toEqual([]);
  });

  it('accepts a timeout on the test, on its suite, or a numeric last argument', () => {
    const body = "() => { execFileSync('x'); }";
    const perTest = `${SPAWN_IMPORT}it('a', ${body}, ${SCAN_TIMEOUT_MS});`;
    const options = `${SPAWN_IMPORT}it('a', { timeout: 5 }, ${body});`;
    const constant = `${SPAWN_IMPORT}it('a', ${body}, SCAN_TIMEOUT_MS);`;
    const sum = `${SPAWN_IMPORT}it('a', ${body}, SCRIPT_TIMEOUT_MS + 5_000);`;
    const suite = `${SPAWN_IMPORT}describe('s', { timeout: 5 }, () => { it('a', ${body}); });`;
    for (const text of [perTest, options, constant, sum, suite]) {
      expect(uncoveredHeavyTests('a.test.ts', text)).toEqual([]);
    }
  });

  it('flags the sibling test that a timeout on another test does not cover', () => {
    const body = "() => { execFileSync('x'); }";
    const text = `${SPAWN_IMPORT}it('a', ${body}, 5);\nit('b', ${body});`;
    expect(uncoveredHeavyTests('a.test.ts', text)).toEqual(['a.test.ts:3']);
  });

  it('leaves a test that spawns nothing, and a spawn name not from child_process', () => {
    expect(uncoveredHeavyTests('a.test.ts', "it('a', () => { expect(1).toBe(1); });")).toEqual([]);
    expect(uncoveredHeavyTests('a.test.ts', "it('a', () => { execFileSync('x'); });")).toEqual([]);
  });

  it(
    'every test that spawns a process or scans the repository declares a vitest timeout',
    () => {
      expect(
        repositoryOffenders(),
        'declare { timeout: SUBPROCESS_TEST_TIMEOUT_MS } on the describe or the test; the child `timeout` option does not move vitest 5 s default, so a loaded machine fails the test before the child timeout fires (see scripts/__tests__/check-no-dashes.test.ts)',
      ).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
