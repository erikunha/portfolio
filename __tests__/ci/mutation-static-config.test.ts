import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import strykerConfig, { CONSTANT_ONLY_MODULES } from '@/stryker.config.mjs';

const config = strykerConfig as Record<string, unknown>;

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
