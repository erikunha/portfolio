import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';
import { AI_EVAL_PAY_ENTRY, aiEvalInputFiles } from '../ci/ai-eval-hash.ts';
import { importClosure, resolveSpecifier } from '../lib/import-closure.ts';

const REPOSITORY = process.cwd();
const SOURCE = /\.[cm]?[jt]sx?$/;
const LOCAL_SPECIFIER = /^(?:\.{1,2}(?:\/|$)|@\/)/;
const WRITE_ONLY_FS: ReadonlySet<string> = new Set(['mkdirSync', 'writeFileSync']);
const LOADS_UNSEEN_CODE = /^(?:node:)?(?:child_process|module|vm|worker_threads)$/;
const FILE_SYSTEM = /^(?:node:)?fs(?:\/promises)?$/;
const PROCESS_FILE_READERS: ReadonlySet<string> = new Set(['loadEnvFile', 'getBuiltinModule']);
const AI_PACKAGE = /^(?:ai|@ai-sdk\/.+)@/;

const PACKAGES_THE_EVAL_LOADS: Readonly<Record<string, string>> = {
  ai: 'hashed: the lockfile versions of ai and @ai-sdk/*',
  zod: 'validates content, the request and the corpus: the prompt bytes are held by a fixture',
  'next/server': 'carries the request and defers work after the response',
  pino: 'writes logs',
  '@upstash/ratelimit': 'the run deletes the Redis credentials before the first request',
  '@upstash/redis': 'the run deletes the Redis credentials before the first request',
  'server-only': 'the run maps it to scripts/eval/empty-module.ts',
  'node:crypto': 'part of Node, whose version is hashed through .nvmrc',
  'node:fs': 'part of Node, allowed for writing only',
  'node:net': 'part of Node, whose version is hashed through .nvmrc',
  'node:path': 'part of Node, whose version is hashed through .nvmrc',
};

function moduleReferences(source: ts.SourceFile): { named: ts.Node[]; computed: string[] } {
  const named: ts.Node[] = [];
  const computed: string[] = [];
  const walk = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined
    ) {
      named.push(node);
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText(source) === 'require')
    ) {
      const [argument] = node.arguments;
      if (argument !== undefined && ts.isStringLiteralLike(argument)) named.push(node);
      else computed.push(`computed import ${node.getText(source)}`);
    }
    if (ts.isPropertyAccessExpression(node) && PROCESS_FILE_READERS.has(node.name.text)) {
      computed.push(`process.${node.name.text}`);
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return { named, computed };
}

function specifierOf(node: ts.Node): string {
  if (ts.isCallExpression(node)) return (node.arguments[0] as ts.StringLiteralLike).text;
  const { moduleSpecifier } = node as ts.ImportDeclaration;
  return (moduleSpecifier as ts.StringLiteral).text;
}

function readsAFile(node: ts.Node): boolean {
  if (!ts.isImportDeclaration(node)) return true;
  const clause = node.importClause;
  if (clause === undefined || clause.name !== undefined) return true;
  const bindings = clause.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return true;
  return bindings.elements.some(
    (element) => !WRITE_ONLY_FS.has((element.propertyName ?? element.name).text),
  );
}

function scan(root: string, entry: string): { unseen: string[]; packages: string[] } {
  const closure = importClosure([entry], root);
  const unseen: string[] = [];
  const packages = new Set<string>();
  for (const file of closure.filter((name) => SOURCE.test(name))) {
    // behavioral-test-allow: the import graph of the sources is the input under test
    const text = readFileSync(join(root, file), 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const { named, computed } = moduleReferences(source);
    unseen.push(...computed.map((finding) => `${file}: ${finding}`));
    for (const node of named) {
      const specifier = specifierOf(node);
      if (LOCAL_SPECIFIER.test(specifier)) {
        const target = resolveSpecifier(specifier, file, root);
        if (target === null || !closure.includes(target)) {
          unseen.push(`${file}: unresolved ${specifier}`);
        }
        continue;
      }
      packages.add(specifier);
      if (LOADS_UNSEEN_CODE.test(specifier)) unseen.push(`${file}: imports ${specifier}`);
      if (FILE_SYSTEM.test(specifier) && readsAFile(node)) {
        unseen.push(`${file}: reads through ${specifier}`);
      }
    }
  }
  return { unseen, packages: [...packages].sort() };
}

function scanFiles(files: Record<string, string>): string[] {
  const root = mkdtempSync(join(tmpdir(), 'ai-eval-unseen-'));
  try {
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), body);
    }
    return scan(root, 'entry.ts').unseen;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function compilerOptions(file: string): { extends?: string; options: Record<string, unknown> } {
  // behavioral-test-allow: the compiler settings of the run are the input under test
  const text = readFileSync(join(REPOSITORY, file), 'utf8');
  const { config } = ts.parseConfigFileTextToJson(file, text) as {
    config: { extends?: string; compilerOptions?: Record<string, unknown> };
  };
  return {
    ...(config.extends === undefined ? {} : { extends: config.extends }),
    options: config.compilerOptions ?? {},
  };
}

describe('the eval has no input that its import closure cannot see', () => {
  it('reads no file at run time and computes no import', () => {
    expect(
      scan(REPOSITORY, AI_EVAL_PAY_ENTRY).unseen,
      'the pay list is the import closure: import this input, or add it to AI_EVAL_PAY_UNIMPORTED in scripts/ci/ai-eval-hash.ts',
    ).toEqual([]);
  });

  it.each([
    ['a file read', "import { readFileSync } from 'node:fs';\nreadFileSync('a.json');"],
    ['a promised file read', "import { readFile } from 'node:fs/promises';\nawait readFile('a');"],
    ['a whole file system import', "import * as fs from 'node:fs';\nfs.readFileSync('a');"],
    ['a computed import', "const name = './a';\nawait import(name);"],
    ['a computed require', 'require(process.env.MODULE);'],
    ['a child process', "import { execFileSync } from 'node:child_process';\nexecFileSync('a');"],
    ['an env file', "process.loadEnvFile('.env');"],
    ['an import that resolves to nothing', "import '@/missing';"],
  ])('reports %s', (_name, body) => {
    expect(scanFiles({ 'entry.ts': body })).toHaveLength(1);
  });

  it('accepts writing a result file and importing a sibling', () => {
    expect(
      scanFiles({
        'entry.ts': "import { writeFileSync } from 'node:fs';\nimport './sibling';",
        'sibling.ts': 'export {};',
      }),
    ).toEqual([]);
  });

  it('says for every package the eval loads how its version reaches the pay decision or why it cannot', () => {
    expect(scan(REPOSITORY, AI_EVAL_PAY_ENTRY).packages).toEqual(
      Object.keys(PACKAGES_THE_EVAL_LOADS).sort(),
    );
  });

  it('patches no AI package, whose patch the hashed versions would not show', () => {
    // behavioral-test-allow: the resolved packages of the run are the input under test
    const lock = readFileSync(join(REPOSITORY, 'pnpm-lock.yaml'), 'utf8');
    const patched = lock
      .split('\n')
      .map((line) => line.trim().replace(/^'/, ''))
      .filter((line) => AI_PACKAGE.test(line) && line.includes('patch_hash'));
    expect(patched).toEqual([]);
  });

  it('resolves modules only through the aliases the walk follows, from settings it pays for', () => {
    const run = 'scripts/eval/tsconfig.eval.json';
    const own = compilerOptions(run);
    const base = posix.join(posix.dirname(run), own.extends ?? '');
    const inherited = compilerOptions(base);
    expect(inherited.extends).toBeUndefined();
    expect(own.options.paths).toEqual({
      '@/*': ['../../*'],
      'server-only': ['./empty-module.ts'],
      'client-only': ['./empty-module.ts'],
    });
    for (const settings of [own.options, inherited.options]) {
      expect(settings.baseUrl).toBeUndefined();
    }
    expect(aiEvalInputFiles({ root: REPOSITORY })).toEqual(expect.arrayContaining([run, base]));
  });

  it('gets no environment from the setup action, which the pay list leaves out', () => {
    // behavioral-test-allow: the action that prepares the eval step is the input under test
    const action = readFileSync(join(REPOSITORY, '.github/actions/setup/action.yml'), 'utf8');
    expect(action).not.toMatch(/GITHUB_ENV|^\s*env:/m);
  });
});
