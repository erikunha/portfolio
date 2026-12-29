import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';

const SCAN_TIMEOUT_MS = 60_000;
const API_DIR = path.join(process.cwd(), 'app', 'api');
const ROUTE_FILE = 'route.ts';
const ENVELOPE_MODULE = '@/lib/server/route';
const ENVELOPE_BUILDERS = new Set(['ok', 'defineHandler']);
const HTTP_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT']);
const RESPONSE_GLOBALS = new Set(['NextResponse', 'Response']);

const OWN_SHAPE = [
  '/api/ask',
  '/api/city/[version]',
  '/api/csp-report',
  '/api/erik.json',
  '/api/healthz',
  '/api/mcp',
  '/api/status',
];

const isExported = (node: ts.Statement): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword);

function envelopeImports(file: ts.SourceFile): Set<string> {
  const names = file.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement)) return [];
    if ((statement.moduleSpecifier as ts.StringLiteral).text !== ENVELOPE_MODULE) return [];
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) return [];
    return bindings.elements
      .filter((element) => ENVELOPE_BUILDERS.has((element.propertyName ?? element.name).text))
      .map((element) => element.name.text);
  });
  return new Set(names);
}

function declarations(file: ts.SourceFile): Map<string, ts.Node> {
  const found = new Map<string, ts.Node>();
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      found.set(statement.name.text, statement);
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (ts.isIdentifier(name) && initializer) found.set(name.text, initializer);
    }
  }
  return found;
}

function exportedMethods(file: ts.SourceFile): string[] {
  return file.statements.flatMap((statement) => {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (!clause || !ts.isNamedExports(clause)) return ['*'];
      return clause.elements.map(({ name }) => name.text).filter((name) => HTTP_METHODS.has(name));
    }
    if (!isExported(statement)) return [];
    const names = ts.isFunctionDeclaration(statement)
      ? [statement.name?.text ?? '']
      : ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.map(({ name }) => name.getText(file))
        : [];
    return names.filter((name) => HTTP_METHODS.has(name));
  });
}

function identifiersIn(node: ts.Node): ts.Identifier[] {
  if (ts.isTypeNode(node)) return [];
  if (ts.isIdentifier(node)) return [node];
  return node.getChildren().flatMap(identifiersIn);
}

function answersInTheEnvelope(source: string): boolean {
  const file = ts.createSourceFile(ROUTE_FILE, source, ts.ScriptTarget.Latest, true);
  const builders = envelopeImports(file);
  const local = declarations(file);

  const reachesABuilder = (name: string, seen: Set<string>): boolean => {
    if (builders.has(name)) return true;
    const declared = local.get(name);
    if (!declared || seen.has(name)) return false;
    seen.add(name);
    return identifiersIn(declared).some(({ text }) => reachesABuilder(text, seen));
  };

  const methods = exportedMethods(file);
  return (
    methods.length > 0 &&
    methods.every((method) => reachesABuilder(method, new Set())) &&
    !identifiersIn(file).some(({ text }) => RESPONSE_GLOBALS.has(text))
  );
}

function routesWithTheirOwnShape(): string[] {
  return readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file) === ROUTE_FILE)
    .filter((file) => !answersInTheEnvelope(readFileSync(path.join(API_DIR, file), 'utf8')))
    .map((file) => `/api/${path.dirname(file).split(path.sep).join('/')}`)
    .sort();
}

function apiChapter(): string {
  const standards = readFileSync(path.join(process.cwd(), 'STANDARDS.md'), 'utf8');
  return /^## 2\. [\s\S]*?(?=^## 3\. )/m.exec(standards)?.[0] ?? '';
}

describe('the JSON envelope of app/api', { timeout: SCAN_TIMEOUT_MS }, () => {
  it('is left only by the routes listed as having their own shape', () => {
    expect(routesWithTheirOwnShape()).toEqual(OWN_SHAPE);
  });

  it('has every one of those routes named in the API chapter of STANDARDS.md', () => {
    const chapter = apiChapter();

    expect(OWN_SHAPE.filter((route) => !chapter.includes(`\`${route}\``))).toEqual([]);
  });
});

const OK_IMPORT = "import { err, ok } from '@/lib/server/route';\n";

describe('what counts as answering in the envelope', () => {
  it.each([
    [
      'a bound Response.json',
      'const reply = Response.json;\nexport async function GET() { return reply({ a: 1 }); }',
    ],
    [
      'a bound Response.json beside ok',
      `${OK_IMPORT}const reply = Response.json;\nexport async function GET(q) { return q ? ok({ requestId: q }) : reply({ a: 1 }); }`,
    ],
    ['a handler re-exported from lib', "export { GET } from '@/lib/server/scores-handler';"],
    [
      'a re-exported handler beside one that answers with ok',
      `${OK_IMPORT}export { GET } from '@/lib/server/scores-handler';\nexport async function POST() { return ok({ requestId: 'a' }); }`,
    ],
    [
      'an imported handler exported under a method name',
      "import { handler } from '@/lib/server/scores-handler';\nexport const GET = handler;",
    ],
    [
      'a success answered by no envelope builder',
      `${OK_IMPORT}import { handler } from '@/lib/server/scores-handler';\nexport async function GET(q) { return q ? err({ requestId: q }) : handler(q); }`,
    ],
  ])('refuses %s', (_name, source) => {
    expect(answersInTheEnvelope(source)).toBe(false);
  });

  it.each([
    [
      'ok reached through a local function',
      `${OK_IMPORT}const serve = () => ok({ requestId: 'a' });\nexport async function GET(): Promise<Response> { return serve(); }`,
    ],
    [
      'a handler made by defineHandler',
      "import { defineHandler } from '@/lib/server/route';\nconst handle = defineHandler({});\nexport const POST = handle;",
    ],
  ])('accepts %s', (_name, source) => {
    expect(answersInTheEnvelope(source)).toBe(true);
  });
});
