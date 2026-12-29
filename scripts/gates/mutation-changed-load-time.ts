import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import {
  strykerValidationSchema,
  strykerPlugins as vitestPlugins,
} from '@stryker-mutator/vitest-runner';
import type TypeScript from '@typescript/typescript6';
import { gitText } from '../lib/git.ts';
import type { LineRange } from './check-mutation-changed.ts';

const TEST_FILES = ['*.test.ts', '*.test.tsx'];
const POLICY_TESTS = /^(?:__tests__\/(?:meta|ci)|scripts\/__tests__)\//;
const ROOT_ALIAS = '@/';
const RESOLVED_SUFFIXES = ['', '.ts', '.tsx', '/index.ts'];
const MUTANT_SWITCH = /^stry(?:MutAct|Cov)_/;
const STATIC_ACTIVATION = 'static';
const REPORTED_STACK_LINES = 6;

type Hits = Record<string, number>;

interface DryRunResult {
  tests?: { id: string; fileName?: string }[];
  mutantCoverage?: { static: Hits; perTest: Record<string, Hits> };
}

interface MutantRunOptions {
  activeMutant: { id: string };
  sandboxFileName: string;
  mutantActivation: string;
}

interface VitestContext {
  state: { errorsSet: Set<unknown> };
  start(files?: string[]): Promise<unknown>;
}

interface ReportedError {
  name?: string;
  message?: string;
  stack?: string;
  type?: string;
  VITEST_TEST_PATH?: string;
  VITEST_TEST_NAME?: string;
}

interface Initialised {
  ctx?: VitestContext;
  init(): Promise<void>;
}

interface Runner extends Initialised {
  dryRun(options: { files?: string[] }): Promise<DryRunResult>;
  mutantRun(options: MutantRunOptions): Promise<unknown>;
}

interface RunnerPlugin {
  kind: string;
  name: string;
  factory: ((injector: unknown) => Runner) & { inject?: readonly string[] };
}

function typescript(): typeof TypeScript {
  return createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;
}

function importTarget(test: string, specifier: string): string | undefined {
  if (specifier.startsWith(ROOT_ALIAS)) return specifier.slice(ROOT_ALIAS.length);
  if (specifier.startsWith('.')) return join(dirname(test), specifier);
  return undefined;
}

function importersByFile(tests: readonly string[]): (file: string) => ReadonlySet<string> {
  const ts = typescript();
  const importers = new Map<string, Set<string>>();
  for (const test of tests) {
    if (test === '' || POLICY_TESTS.test(test)) continue;
    const { importedFiles } = ts.preProcessFile(readFileSync(test, 'utf8'), true, true);
    for (const { fileName } of importedFiles) {
      const target = importTarget(test, fileName);
      if (target === undefined) continue;
      for (const suffix of RESOLVED_SUFFIXES) {
        const path = `${target}${suffix}`;
        importers.set(path, (importers.get(path) ?? new Set()).add(test));
      }
    }
  }
  return (file) => importers.get(file) ?? new Set();
}

function loadTimeMutantIds(path: string): Set<string> {
  const ts = typescript();
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    false,
  );
  const ids = new Set<string>();
  const visit = (node: TypeScript.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      MUTANT_SWITCH.test(node.expression.text)
    ) {
      for (const argument of node.arguments) {
        if (ts.isStringLiteral(argument)) ids.add(argument.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return ids;
}

type Coverage = NonNullable<DryRunResult['mutantCoverage']>;

function moveToJudges(
  id: string,
  { static: atLoad, perTest }: Coverage,
  judges: readonly string[],
) {
  const covered = Object.values(perTest);
  const hits = covered.reduce((sum, ofTest) => sum + (ofTest[id] ?? 0), 0);
  if (hits === 0 && atLoad[id] === undefined) return;
  for (const ofTest of covered) Reflect.deleteProperty(ofTest, id);
  for (const judge of judges) perTest[judge] = { ...perTest[judge], [id]: hits || 1 };
}

function assignImporters({ tests = [], mutantCoverage }: DryRunResult, files: readonly string[]) {
  if (!mutantCoverage) return;
  const testFile = ({ fileName }: { fileName?: string }) =>
    fileName ? relative(process.cwd(), fileName) : '';
  const testFiles = [...new Set(tests.map(testFile))];
  const importersOf = importersByFile(testFiles);
  for (const file of files) {
    const importers = importersOf(relative(process.cwd(), file));
    const judges = tests.filter((test) => importers.has(testFile(test))).map(({ id }) => id);
    if (judges.length === 0) continue;
    for (const id of loadTimeMutantIds(file)) moveToJudges(id, mutantCoverage, judges);
  }
}

function readableError(error: unknown): unknown {
  if (error instanceof Error || typeof error !== 'object' || error === null) return error;
  const { name = 'Error', message = '', stack = '', ...origin }: ReportedError = error;
  const { type = 'Unhandled error', VITEST_TEST_PATH: path, VITEST_TEST_NAME: test } = origin;
  const during = test ? `, test "${test}"` : '';
  const readable = new Error(`${message} [${type} in ${path ?? 'an unknown file'}${during}]`);
  readable.name = name;
  readable.stack = stack.split('\n').slice(0, REPORTED_STACK_LINES).join('\n');
  return readable;
}

export function withReadableErrors(runner: Initialised) {
  const init = runner.init.bind(runner);
  runner.init = async () => {
    await init();
    const { ctx } = runner;
    if (!ctx) return;
    const start = ctx.start.bind(ctx);
    ctx.start = async (files) => {
      try {
        return await start(files);
      } finally {
        const { errorsSet } = ctx.state;
        const reported = [...errorsSet].map(readableError);
        errorsSet.clear();
        for (const error of reported) errorsSet.add(error);
      }
    };
  };
}

const [vitest] = vitestPlugins as unknown as [RunnerPlugin];

function loadTimeRunner(injector: unknown): Runner {
  const runner = vitest.factory(injector);
  withReadableErrors(runner);
  const dryRun = runner.dryRun.bind(runner);
  const mutantRun = runner.mutantRun.bind(runner);
  const loadTime = new Map<string, Set<string>>();
  runner.dryRun = async (options) => {
    const result = await dryRun(options);
    assignImporters(result, options.files ?? []);
    return result;
  };
  runner.mutantRun = (options) => {
    const file = options.sandboxFileName;
    const ids = loadTime.get(file) ?? loadTimeMutantIds(file);
    loadTime.set(file, ids);
    return mutantRun(
      ids.has(options.activeMutant.id)
        ? { ...options, mutantActivation: STATIC_ACTIVATION }
        : options,
    );
  };
  return runner;
}
loadTimeRunner.inject = vitest.factory.inject;

export const strykerPlugins = [{ kind: vitest.kind, name: vitest.name, factory: loadTimeRunner }];
export { strykerValidationSchema };

export async function loadTimeTests(
  file: string,
  content: string,
  range: LineRange,
): Promise<string[]> {
  const { runsOnlyAtLoad } = await import('./mutation-changed-split.ts');
  if (!(await runsOnlyAtLoad(file, content, range))) return [];
  const tests = gitText(['ls-files', '-z', '--', ...TEST_FILES]).split('\0');
  return [...importersByFile(tests)(file)];
}
