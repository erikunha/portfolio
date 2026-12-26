import ts from '@typescript/typescript6';

const SHIM_READ_PROPERTIES: ReadonlySet<string> = new Set(['env', 'emit']);
const MODULE_CALLS: ReadonlySet<string> = new Set(['i', 'r']);
const NAMESPACE_CALL = 'i';
const DEFAULT_EXPORT = 'default';
const COMPUTED = 'a computed property';
const PASSED_ON = 'the whole object';
const UNKNOWN_CALL = 'a call the gate cannot follow';

const COMPARISONS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

type Shape = 'namespace' | 'exports';

export interface Chunk {
  name: string;
  source: ts.SourceFile;
}

export interface ShimRead {
  chunk: string;
  property: string;
}

function walk(node: ts.Node, visit: (child: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

export function parseChunk(name: string, text: string): Chunk {
  return { name, source: ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true) };
}

function isEmptyEnv(node: ts.Expression): boolean {
  if (!ts.isObjectLiteralExpression(node) || node.properties.length !== 1) return false;
  const [env] = node.properties;
  return (
    env !== undefined &&
    ts.isPropertyAssignment(env) &&
    env.name.getText() === 'env' &&
    ts.isObjectLiteralExpression(env.initializer) &&
    env.initializer.properties.length === 0
  );
}

function isShimFactory(node: ts.Node): boolean {
  if (!ts.isArrowFunction(node) || !ts.isBlock(node.body)) return false;
  const [statement, ...rest] = node.body.statements;
  if (!statement || rest.length > 0 || !ts.isExpressionStatement(statement)) return false;
  const { expression } = statement;
  return (
    ts.isBinaryExpression(expression) &&
    ts.isPropertyAccessExpression(expression.left) &&
    expression.left.name.text === 'exports' &&
    isEmptyEnv(expression.right)
  );
}

function idsBefore(factory: ts.Node): string[] {
  const list = factory.parent;
  if (!ts.isArrayLiteralExpression(list)) return [];
  const ids: string[] = [];
  for (let at = list.elements.indexOf(factory as ts.Expression) - 1; at >= 0; at--) {
    const element = list.elements[at];
    if (!element || !ts.isNumericLiteral(element)) break;
    ids.push(element.text);
  }
  return ids;
}

export function shimModuleIds(chunks: readonly Chunk[]): Set<string> {
  const ids = new Set<string>();
  for (const { source } of chunks) {
    walk(source, (node) => {
      if (isShimFactory(node)) for (const id of idsBefore(node)) ids.add(id);
    });
  }
  return ids;
}

function checkerFor({ name, source }: Chunk): ts.TypeChecker {
  const host: ts.CompilerHost = {
    getSourceFile: (file) => (file === name ? source : undefined),
    getDefaultLibFileName: () => '',
    writeFile: () => undefined,
    getCurrentDirectory: () => '',
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (file) => file === name,
    readFile: () => undefined,
  };
  return ts
    .createProgram([name], { allowJs: true, noLib: true, noResolve: true }, host)
    .getTypeChecker();
}

function onlyTests(node: ts.Expression, parent: ts.Node): boolean {
  if (ts.isTypeOfExpression(parent) || ts.isExpressionStatement(parent)) return true;
  if (ts.isVoidExpression(parent) || ts.isPrefixUnaryExpression(parent)) return true;
  if (ts.isIfStatement(parent)) return parent.expression === node;
  if (ts.isConditionalExpression(parent)) return parent.condition === node;
  if (!ts.isBinaryExpression(parent)) return false;
  const operator = parent.operatorToken.kind;
  if (COMPARISONS.has(operator)) return true;
  const discards =
    operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.CommaToken;
  return discards && parent.left === node;
}

function carriesOn(node: ts.Expression, parent: ts.Node): parent is ts.Expression {
  if (ts.isParenthesizedExpression(parent)) return true;
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.CommaToken &&
    parent.right === node
  );
}

function isAssignedFrom(node: ts.Expression, parent: ts.Node): parent is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    parent.right === node
  );
}

function isWrite(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isVariableDeclaration(parent) || ts.isBindingElement(parent)) return parent.name === node;
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    parent.left === node
  );
}

function referencesTo(source: ts.SourceFile, checker: ts.TypeChecker, name: ts.Identifier) {
  const symbol = checker.getSymbolAtLocation(name);
  const references: ts.Identifier[] = [];
  walk(source, (node) => {
    if (!ts.isIdentifier(node) || node.text !== name.text || isWrite(node)) return;
    const found = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
    if (found === symbol) references.push(node);
  });
  return references;
}

class ReadCollector {
  readonly properties: string[] = [];
  private readonly followed = new Set<ts.Symbol | undefined>();
  private checker: ts.TypeChecker | undefined;

  constructor(private readonly chunk: Chunk) {}

  follow(node: ts.Expression, shape: Shape): void {
    const { parent } = node;
    if (carriesOn(node, parent)) this.follow(parent, shape);
    else if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
      this.read(parent.name.text, shape, parent);
    } else if (ts.isElementAccessExpression(parent) && parent.expression === node) {
      this.readKey(parent, shape);
    } else if (ts.isVariableDeclaration(parent) && parent.initializer === node) {
      this.bind(parent.name, shape);
    } else if (isAssignedFrom(node, parent)) this.bind(parent.left, shape);
    else if (!onlyTests(node, parent)) this.properties.push(PASSED_ON);
  }

  private readKey(access: ts.ElementAccessExpression, shape: Shape): void {
    const { argumentExpression: key } = access;
    if (ts.isStringLiteral(key)) this.read(key.text, shape, access);
    else this.properties.push(COMPUTED);
  }

  private read(property: string, shape: Shape, access: ts.Expression): void {
    if (shape === 'namespace' && property === DEFAULT_EXPORT) {
      this.follow(access, 'exports');
      return;
    }
    this.properties.push(property);
  }

  private bind(target: ts.Node, shape: Shape): void {
    if (ts.isObjectBindingPattern(target)) {
      for (const element of target.elements) this.destructure(element, shape);
      return;
    }
    if (!ts.isIdentifier(target)) {
      this.properties.push(PASSED_ON);
      return;
    }
    this.checker ??= checkerFor(this.chunk);
    const symbol = this.checker.getSymbolAtLocation(target);
    if (this.followed.has(symbol)) return;
    this.followed.add(symbol);
    for (const reference of referencesTo(this.chunk.source, this.checker, target)) {
      this.follow(reference, shape);
    }
  }

  private destructure(element: ts.BindingElement, shape: Shape): void {
    if (element.dotDotDotToken) {
      this.properties.push(PASSED_ON);
      return;
    }
    const property = (element.propertyName ?? element.name).getText();
    if (shape === 'namespace' && property === DEFAULT_EXPORT) {
      this.bind(element.name, 'exports');
      return;
    }
    this.properties.push(property);
  }
}

function loadedId(call: ts.CallExpression, ids: ReadonlySet<string>): boolean {
  const [argument, ...rest] = call.arguments;
  if (!argument || rest.length > 0) return false;
  return ts.isNumericLiteral(argument) && ids.has(argument.text);
}

function moduleShape({ expression }: ts.CallExpression): Shape | null {
  if (!ts.isPropertyAccessExpression(expression)) return null;
  const method = expression.name.text;
  if (!MODULE_CALLS.has(method)) return null;
  return method === NAMESPACE_CALL ? 'namespace' : 'exports';
}

export function shimReads(chunk: Chunk, ids: ReadonlySet<string>): ShimRead[] {
  const collector = new ReadCollector(chunk);
  walk(chunk.source, (node) => {
    if (!ts.isCallExpression(node) || !loadedId(node, ids)) return;
    const shape = moduleShape(node);
    if (shape) collector.follow(node, shape);
    else collector.properties.push(UNKNOWN_CALL);
  });
  return collector.properties.map((property) => ({ chunk: chunk.name, property }));
}

export const isAllowedRead = ({ property }: ShimRead): boolean =>
  SHIM_READ_PROPERTIES.has(property);
