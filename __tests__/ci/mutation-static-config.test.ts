import { readFileSync } from 'node:fs';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';
import { inMutateSet } from '@/scripts/gates/check-mutation-changed';
import { trackedFiles } from '@/scripts/lib/git';
import strykerConfig, { CONSTANT_ONLY_MODULES } from '@/stryker.config.mjs';

const config = strykerConfig as Record<string, unknown>;
const CONTRACT_SUITES = trackedFiles().filter((file) => file.endsWith('.contract.ts'));

const BRANCHING_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

function isLogic(node: ts.Node): boolean {
  if (ts.isBinaryExpression(node)) return BRANCHING_OPERATORS.has(node.operatorToken.kind);
  return (
    (ts.isFunctionLike(node) && 'body' in node) ||
    ts.isIfStatement(node) ||
    ts.isSwitchStatement(node) ||
    ts.isConditionalExpression(node) ||
    ts.isIterationStatement(node, false) ||
    ts.isTryStatement(node)
  );
}

function holdsLogic(source: string): boolean {
  const visit = (node: ts.Node): boolean =>
    isLogic(node) || (ts.forEachChild(node, visit) ?? false);
  return visit(ts.createSourceFile('module.ts', source, ts.ScriptTarget.Latest, true));
}

describe('stryker static mutants', () => {
  it('ignores the mutants that only run while a file loads, because each one reruns the whole suite', () => {
    expect(config.ignoreStatic).toBe(true);
  });
});

describe('stryker sandbox sources', () => {
  it('keeps every file it does not mutate byte for byte, so tests that hash sources hold there', () => {
    expect(strykerConfig.disableTypeChecks).toBe(false);
  });
});

describe('constant-only modules left out of the mutate set', () => {
  it('excludes each one from mutation', () => {
    expect(strykerConfig.mutate).toEqual(
      expect.arrayContaining(CONSTANT_ONLY_MODULES.map((file) => `!${file}`)),
    );
  });

  it.each(CONSTANT_ONLY_MODULES)('holds no function and no branch in %s', (file) => {
    expect(holdsLogic(readFileSync(file, 'utf8'))).toBe(false);
  });

  it.each([
    'export function f() { return 1; }',
    'export const f = () => 1;',
    'export const a = process.env.A ?? "b";',
    'export const a = 1 > 0 ? 1 : 2;',
  ])('would send %s back to the mutate set', (source) => {
    expect(holdsLogic(source)).toBe(true);
  });
});

function importsTestRunner(source: string): boolean {
  return ts
    .createSourceFile('module.ts', source, ts.ScriptTarget.Latest, true)
    .statements.some(
      (statement) =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === 'vitest',
    );
}

describe('shared contract suites left out of the mutate set', () => {
  it('mutates none of them', () => {
    expect(CONTRACT_SUITES.length).toBeGreaterThan(0);
    expect(CONTRACT_SUITES.filter((file) => inMutateSet(file, strykerConfig.mutate))).toEqual([]);
  });

  it.each(CONTRACT_SUITES)(
    'holds %s to being a test suite, so no production module hides behind the suffix',
    (file) => {
      expect(importsTestRunner(readFileSync(file, 'utf8'))).toBe(true);
    },
  );
});
