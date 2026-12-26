import ts from '@typescript/typescript6';

const REQUIRE = 'require';

function wraps(
  node: ts.Node,
): node is
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.SatisfiesExpression
  | ts.NonNullExpression
  | ts.TypeAssertion
  | ts.ExpressionWithTypeArguments {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isExpressionWithTypeArguments(node)
  );
}

function unwrapped(node: ts.Node): ts.Node {
  return wraps(node) ? unwrapped(node.expression) : node;
}

function textOf(node: ts.Node | undefined): string[] {
  if (node === undefined) return [];
  const inner = unwrapped(node);
  return ts.isStringLiteralLike(inner) ? [inner.text] : [];
}

function loadsModule(call: ts.CallExpression): boolean {
  const expression = unwrapped(call.expression);
  return (
    expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(expression) && expression.text === REQUIRE)
  );
}

function specifierOf(node: ts.Node): string[] {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return textOf(node.moduleSpecifier);
  if (ts.isExternalModuleReference(node)) return textOf(node.expression);
  if (ts.isModuleDeclaration(node)) return textOf(node.name);
  if (ts.isImportTypeNode(node))
    return ts.isLiteralTypeNode(node.argument) ? textOf(node.argument.literal) : [];
  if (ts.isCallExpression(node) && loadsModule(node)) return textOf(node.arguments[0]);
  return [];
}

export function importedSpecifiers(file: string, text: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    found.push(...specifierOf(node));
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return found;
}
