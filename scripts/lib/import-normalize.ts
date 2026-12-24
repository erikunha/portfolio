import { createRequire } from 'node:module';
import type TypeScript from '@typescript/typescript6';

export type PathMove = readonly [from: string, to: string];

export interface ImportOnlyOptions {
  fileName?: string;
  moves?: readonly PathMove[];
}

interface Canonical {
  imports: string[];
  body: string[];
}

const TYPESCRIPT_MODULE = '@typescript/typescript6';
const DEFAULT_FILE_NAME = 'file.ts';
const CODE_PATH = /\.[cm]?[jt]sx?$/;
const SOURCE_EXTENSION = /\.(?:tsx?|mts|cts|mjs|cjs|jsx?)$/;
const RELATIVE_PATH_LITERAL = /^(['"`])(?:\.{1,2}\/|@\/)[^'"`\n]*\1$/;
const PATH_PLACEHOLDER = "''";
const IMPORT_STATEMENT = /^import\b[^;]*;/gm;
const RELATIVE_PATH_LITERALS = /(['"`])(?:\.{1,2}\/|@\/)[^'"`\n]*\1/g;
const NO_TEXT = '';
const COMMA_BEFORE_CLOSER = /,(?=[)\]}])/g;
const ALIAS_PREFIX = '@/';
const WORD_RUN = /\s+/g;
const SINGLE_SPACE = ' ';
const TRAILING_COMMA_CLOSERS = new Set([')', ']', '}']);
const COMMA = ',';
const SPECIFIER_SEPARATOR = '|';
const TYPE_MARKER = 'type ';
const SIDE_EFFECT_MARKER = 'side-effect';
const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;
const REGEX_ESCAPE = '\\$&';
const NOT_PATH_BEFORE = '(?<![\\w@/.-])';
const NOT_PATH_AFTER = '(?![\\w/-]|\\.[a-z])';
const ALTERNATION = '|';
const GLOBAL = 'g';
const SLASH = '/';
const ESCAPED_SLASH = '\\/';

export function isCodePath(path: string): boolean {
  return CODE_PATH.test(path);
}

function stripExtension(path: string): string {
  return path.replace(SOURCE_EXTENSION, '');
}

function escapeRegex(text: string): string {
  return text.replace(REGEX_SPECIALS, REGEX_ESCAPE);
}

function escapeSlashes(path: string): string {
  return path.replaceAll(SLASH, ESCAPED_SLASH);
}

export function revertMoves(text: string, moves: readonly PathMove[]): string {
  if (moves.length === 0) return text;
  const reverse = new Map<string, string>();
  const remember = (to: string, from: string): void => {
    reverse.set(to, from);
    reverse.set(escapeSlashes(to), escapeSlashes(from));
  };
  for (const [from, to] of moves) {
    remember(to, from);
    remember(`${ALIAS_PREFIX}${stripExtension(to)}`, `${ALIAS_PREFIX}${stripExtension(from)}`);
    remember(stripExtension(to), stripExtension(from));
  }
  const alternatives = [...reverse.keys()].sort((a, b) => b.length - a.length).map(escapeRegex);
  const pattern = new RegExp(
    `${NOT_PATH_BEFORE}(?:${alternatives.join(ALTERNATION)})${NOT_PATH_AFTER}`,
    GLOBAL,
  );
  return text.replace(pattern, (match) => reverse.get(match) ?? match);
}

let loaded: typeof TypeScript | undefined;

function compiler(): typeof TypeScript {
  loaded ??= createRequire(import.meta.url)(TYPESCRIPT_MODULE) as typeof TypeScript;
  return loaded;
}

function commentsAround(text: string, node: TypeScript.Node): string[] {
  const ts = compiler();
  const ranges = [
    ...(ts.getLeadingCommentRanges(text, node.pos) ?? []),
    ...(ts.getTrailingCommentRanges(text, node.end) ?? []),
  ];
  return ranges.map(({ pos, end }) => text.slice(pos, end));
}

function leafTokens(node: TypeScript.Node, source: TypeScript.SourceFile, out: string[]): void {
  const ts = compiler();
  if (ts.isJSDoc(node)) return;
  const children = node.getChildren(source);
  if (children.length > 0) {
    for (const child of children) leafTokens(child, source, out);
    return;
  }
  out.push(...commentsAround(source.text, node));
  if (node.kind === ts.SyntaxKind.JsxText) {
    const collapsed = node.getText(source).replace(WORD_RUN, SINGLE_SPACE).trim();
    if (collapsed !== '') out.push(collapsed);
    return;
  }
  const text = node.getText(source);
  if (text === '') return;
  out.push(RELATIVE_PATH_LITERAL.test(text) ? PATH_PLACEHOLDER : text);
}

function importKey(declaration: TypeScript.ImportDeclaration): string {
  const ts = compiler();
  const clause = declaration.importClause;
  if (clause === undefined) return SIDE_EFFECT_MARKER;
  const parts: string[] = [clause.isTypeOnly ? TYPE_MARKER : '', clause.name?.text ?? ''];
  const bindings = clause.namedBindings;
  if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
    parts.push(`* as ${bindings.name.text}`);
  } else if (bindings !== undefined) {
    const named = bindings.elements
      .map(
        (element) =>
          `${element.isTypeOnly ? TYPE_MARKER : ''}${element.propertyName?.text ?? ''}>${element.name.text}`,
      )
      .sort();
    parts.push(`{${named.join(COMMA)}}`);
  }
  parts.push(declaration.attributes?.getText() ?? '');
  return parts.join(SPECIFIER_SEPARATOR);
}

function dropTrailingCommas(tokens: readonly string[]): string[] {
  return tokens.filter((token, index) => {
    const next = tokens[index + 1];
    return !(token === COMMA && next !== undefined && TRAILING_COMMA_CLOSERS.has(next));
  });
}

function canonicalize(text: string, fileName: string): Canonical {
  const ts = compiler();
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const imports: string[] = [];
  const body: string[] = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      imports.push([...commentsAround(text, statement), importKey(statement)].join('\n'));
      continue;
    }
    leafTokens(statement, source, body);
  }
  leafTokens(source.endOfFileToken, source, body);
  return { imports: imports.sort(), body: dropTrailingCommas(body) };
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function fingerprint(text: string): string {
  return text
    .replace(IMPORT_STATEMENT, NO_TEXT)
    .replace(RELATIVE_PATH_LITERALS, PATH_PLACEHOLDER)
    .replace(WORD_RUN, NO_TEXT)
    .replace(COMMA_BEFORE_CLOSER, NO_TEXT);
}

export function isImportOnlyChange(
  before: string,
  after: string,
  { fileName = DEFAULT_FILE_NAME, moves = [] }: ImportOnlyOptions = {},
): boolean {
  const reverted = revertMoves(after, moves);
  if (fingerprint(before) !== fingerprint(reverted)) return false;
  const old = canonicalize(before, fileName);
  const next = canonicalize(reverted, fileName);
  return sameList(old.imports, next.imports) && sameList(old.body, next.body);
}
