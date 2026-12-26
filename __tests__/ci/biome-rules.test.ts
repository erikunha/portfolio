import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const ROOT = process.cwd();
const BIOME_BIN = join(ROOT, 'node_modules', '.bin', 'biome');
const SCRATCH_PREFIX = 'biome-rules-';
const ERROR_SEVERITY = 'error';

type Fixture = { rule: string; file: string; source: string };

const PRODUCTION_ROOTS = [
  'app',
  'components',
  'content',
  'design-system',
  'evals',
  'features',
  'lib',
  'scripts',
];
const COGNITIVE_LIMIT = 15;
const PARAMETER_LIMIT = 4;

function branching(complexity: number): string {
  const branches = Array.from({ length: complexity }, () => '  if (flag) return flag;\n').join('');
  return `export function branch(flag: boolean): boolean {\n${branches}  return flag;\n}\n`;
}

function parameterised(count: number): string {
  const names = Array.from({ length: count }, (_, index) => `p${index}`);
  const parameters = names.map((name) => `${name}: string`).join(', ');
  return `export function join(${parameters}): string[] {\n  return [${names.join(', ')}];\n}\n`;
}

const PRODUCTION_VIOLATIONS: Fixture[] = [
  {
    rule: 'complexity/noExcessiveCognitiveComplexity',
    file: 'cognitive.ts',
    source: branching(COGNITIVE_LIMIT + 1),
  },
  {
    rule: 'complexity/useMaxParams',
    file: 'max-params.ts',
    source: parameterised(PARAMETER_LIMIT + 1),
  },
  {
    rule: 'style/noMagicNumbers',
    file: 'magic-number.ts',
    source: 'export const scale = (n: number): number => n * 37;\n',
  },
  {
    rule: 'suspicious/noShadow',
    file: 'shadow.ts',
    source:
      "const label = 'a';\nexport function inner(): string {\n  const label = 'b';\n  return label;\n}\nexport const outer = label;\n",
  },
  {
    rule: 'style/noNegationElse',
    file: 'negation-else.ts',
    source: "export const pick = (on: boolean): string => (!on ? 'a' : 'b');\n",
  },
  {
    rule: 'performance/noReExportAll',
    file: 're-export-all.ts',
    source: "export * from './source';\n",
  },
];

const AT_LIMIT: Fixture[] = [
  {
    rule: 'complexity/noExcessiveCognitiveComplexity',
    file: 'lib/at-limit/cognitive.ts',
    source: branching(COGNITIVE_LIMIT),
  },
  {
    rule: 'complexity/useMaxParams',
    file: 'lib/at-limit/max-params.ts',
    source: parameterised(PARAMETER_LIMIT),
  },
];

const TEST_PATHS: ((stem: string) => string)[] = [
  (stem) => `lib/exempt/${stem}${'.test.ts'}`,
  (stem) => `components/exempt/${stem}${'.spec.ts'}`,
  (stem) => `design-system/exempt/${stem}${'.e2e.ts'}`,
  (stem) => `scripts/__tests__/${stem}.ts`,
  (stem) => `features/tests/${stem}.ts`,
];

const EXEMPT: Fixture[] = TEST_PATHS.flatMap((path) =>
  PRODUCTION_VIOLATIONS.map(({ rule, file, source }) => ({
    rule,
    file: path(file.replace(/\.ts$/, '')),
    source,
  })),
);

const FIXTURES: Fixture[] = [
  ...PRODUCTION_VIOLATIONS.flatMap(({ rule, file, source }) =>
    PRODUCTION_ROOTS.map((root) => ({ rule, file: `${root}/limits/${file}`, source })),
  ),
  ...PRODUCTION_ROOTS.map((root) => ({
    rule: 'style/noNonNullAssertion',
    file: `${root}/limits/non-null.ts`,
    source: 'export const size = (value?: string): number => value!.length;\n',
  })),
  {
    rule: 'suspicious/noEmptyBlockStatements',
    file: 'empty-block.ts',
    source: 'export function noop(): void {}\n',
  },
  {
    rule: 'suspicious/noConsole',
    file: 'console-debug.ts',
    source: "console.debug('x');\n",
  },
  {
    rule: 'suspicious/noLoopFunc',
    file: 'loop-func.ts',
    source:
      'let n = 0;\nconst fns: (() => number)[] = [];\nfor (const item of [1, 2]) {\n  fns.push(() => n + item);\n  n += 1;\n}\n',
  },
  {
    rule: 'suspicious/noDuplicateSelectors',
    file: 'duplicate-selectors.css',
    source: '.a {\n  margin: 0;\n}\n\n.a {\n  padding: 0;\n}\n',
  },
  {
    rule: 'suspicious/noIdenticalTestTitle',
    file: 'identical-title.test.ts',
    source:
      "import { it } from 'vitest';\nit('same', () => undefined);\nit('same', () => undefined);\n",
  },
  {
    rule: 'complexity/useArraySome',
    file: 'array-some.ts',
    source: 'export const has = [1, 2].filter((n) => n > 1).length > 0;\n',
  },
  {
    rule: 'complexity/noUnnecessaryTemplateExpression',
    file: 'template.ts',
    source: `export const x = \`a\${"b"}c\`;\n`,
  },
  {
    rule: 'complexity/useMathMinMax',
    file: 'min-max.ts',
    source: 'export const m = (a: number, b: number) => (a > b ? a : b);\n',
  },
  {
    rule: 'complexity/useRegexpTest',
    file: 'regexp-test.ts',
    source: 'export const ok = (s: string) => (s.match(/a/) ? 1 : 0);\n',
  },
  {
    rule: 'complexity/noPlaywrightUselessAwait',
    file: 'useless-await.spec.ts',
    source:
      "import { test } from '@playwright/test';\ntest('a', async ({ page }) => {\n  await page.locator('a');\n});\n",
  },
  {
    rule: 'correctness/noPlaywrightMissingAwait',
    file: 'missing-await.spec.ts',
    source:
      "import { expect, test } from '@playwright/test';\ntest('a', async ({ page }) => {\n  expect(page.locator('a')).toBeVisible();\n});\n",
  },
  {
    rule: 'correctness/usePlaywrightValidDescribeCallback',
    file: 'describe-callback.spec.ts',
    source:
      "import { test } from '@playwright/test';\ntest.describe('x', async () => {\n  test('a', () => undefined);\n});\n",
  },
  {
    rule: 'security/useIframeSandbox',
    file: 'iframe.tsx',
    source: 'export const F = () => <iframe src="https://example.com" title="x" />;\n',
  },
  {
    rule: 'performance/useDomNodeTextContent',
    file: 'inner-text.ts',
    source: 'export const t = (el: HTMLElement) => el.innerText;\n',
  },
  {
    rule: 'style/useVarsOnTop',
    file: 'vars-on-top.ts',
    source: 'export function f() {\n  console.log(1);\n  var x = 1;\n  return x;\n}\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'lib/process-env.ts',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'lib/nested/process-env.ts',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'lib/nested/process-env.tsx',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'lib/nested/process-env.mjs',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'lib/nested/process-env.mts',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'lib/nested/process-env.cts',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noProcessEnv',
    file: 'app/api/x/route.ts',
    source: 'export const mode = process.env.NODE_ENV;\n',
  },
  {
    rule: 'style/noRestrictedImports',
    file: 'components/deep/nested/deep-import.ts',
    source: "import { x } from '../../x';\nexport const y = x;\n",
  },
  {
    rule: 'style/noRestrictedImports',
    file: 'lib/deep/nested/deep-import.ts',
    source: "import { x } from '../../x';\nexport const y = x;\n",
  },
  {
    rule: 'nursery/noFloatingPromises',
    file: 'floating-promise.ts',
    source:
      'async function work(): Promise<number> {\n  return 1;\n}\nexport function run(): void {\n  work();\n}\n',
  },
  {
    rule: 'nursery/noMisusedPromises',
    file: 'misused-promise.ts',
    source:
      'export async function ready(): Promise<boolean> {\n  return true;\n}\nexport function check(): number {\n  if (ready()) return 1;\n  return 0;\n}\n',
  },
  {
    rule: 'style/useThrowOnlyError',
    file: 'throw-only-error.ts',
    source: "export function fail(): never {\n  throw 'failed';\n}\n",
  },
  {
    rule: 'style/noParameterAssign',
    file: 'parameter-assign.ts',
    source:
      'export function next(count: number): number {\n  count = count + 1;\n  return count;\n}\n',
  },
  {
    rule: 'style/noEnum',
    file: 'enum.ts',
    source: 'export enum Mode {\n  On,\n  Off,\n}\n',
  },
  {
    rule: 'style/useDefaultParameterLast',
    file: 'default-parameter.ts',
    source:
      'export function pad(width = 2, text: string): string {\n  return text.padStart(width);\n}\n',
  },
  {
    rule: 'suspicious/noNestedPromises',
    file: 'nested-promises.ts',
    source:
      'export function chain(a: Promise<number>, b: (n: number) => Promise<number>): Promise<void> {\n  return a.then((n) => {\n    return b(n).then(() => undefined);\n  });\n}\n',
  },
  {
    rule: 'nursery/noTailwindRawColors',
    file: 'raw-color.tsx',
    source: 'export const C = () => <div className="text-red-500" />;\n',
  },
];

const ENV_READ = 'export const mode = process.env.NODE_ENV;\n';
const ENV_MODULE = ['lib', 'env'].join('/');
const CLEAN_ENV_READ_FILES = [
  `${ENV_MODULE}.ts`,
  `${ENV_MODULE}${'.test.ts'}`,
  'lib/env-build.ts',
  'lib/foo.test.ts',
  'lib/foo.test.tsx',
  'lib/foo.test.mjs',
  'lib/foo.test.mts',
  'lib/foo.test.cts',
  'components/x.ts',
];

type Diagnostic = {
  category: string;
  severity: string;
  location: { path: string | { file?: string } };
};

function fileOf(diagnostic: Diagnostic): string | undefined {
  const { path } = diagnostic.location;
  return typeof path === 'string' ? path : path.file;
}

describe('biome.json lint rules', () => {
  let scratch = '';
  let diagnostics: Diagnostic[] = [];

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), SCRATCH_PREFIX));
    const config = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'));
    config.vcs = { enabled: false };
    delete config.plugins;
    config.files = { ignoreUnknown: true, includes: ['**'] };
    writeFileSync(join(scratch, 'biome.json'), JSON.stringify(config));
    copyFileSync(join(ROOT, 'package.json'), join(scratch, 'package.json'));
    const cleanFixtures = CLEAN_ENV_READ_FILES.map((file) => ({ file, source: ENV_READ }));
    for (const { file, source } of [...FIXTURES, ...AT_LIMIT, ...EXEMPT, ...cleanFixtures]) {
      mkdirSync(dirname(join(scratch, file)), { recursive: true });
      writeFileSync(join(scratch, file), source);
    }
    const run = spawnSync(BIOME_BIN, ['lint', '--reporter=json', '--max-diagnostics=none', '.'], {
      cwd: scratch,
      encoding: 'utf8',
    });
    diagnostics = JSON.parse(run.stdout).diagnostics;
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it.each(FIXTURES)('$rule fails the build on a minimal violation in $file', ({ rule, file }) => {
    const hits = diagnostics.filter((d) => d.category === `lint/${rule}` && fileOf(d) === file);
    expect(
      hits,
      `${rule} is not enabled in biome.json: its violations would pass \`pnpm check\``,
    ).not.toHaveLength(0);
    expect(
      hits.every((d) => d.severity === ERROR_SEVERITY),
      `${rule} must be an error in biome.json: a warning does not fail \`pnpm check\``,
    ).toBe(true);
  });

  it.each([...AT_LIMIT, ...EXEMPT])('$rule leaves $file alone', ({ rule, file }) => {
    const hits = diagnostics.filter((d) => d.category === `lint/${rule}` && fileOf(d) === file);
    expect(hits).toHaveLength(0);
  });

  it.each(CLEAN_ENV_READ_FILES)('style/noProcessEnv leaves %s alone', (file) => {
    const hits = diagnostics.filter(
      (d) => d.category === 'lint/style/noProcessEnv' && fileOf(d) === file,
    );
    expect(hits).toHaveLength(0);
  });
});

describe('the command pnpm check runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  function check(source: string) {
    const dir = mkdtempSync(join(tmpdir(), SCRATCH_PREFIX));
    const config = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'));
    config.vcs = { enabled: false };
    delete config.plugins;
    config.files = { includes: ['**/*.ts'] };
    config.json = { formatter: { enabled: false } };
    writeFileSync(join(dir, 'biome.json'), JSON.stringify(config));
    writeFileSync(join(dir, 'seeded.ts'), source);
    const result = runGate('check', { cwd: dir });
    rmSync(dir, { recursive: true, force: true });
    return result;
  }

  it('exits 0 on a clean file', () => {
    const { status, output } = check('export const value = 1;\n');

    expect(status, output).toBe(0);
  });

  it.each([
    ['lint/suspicious/noExplicitAny', 'export const value = (input: any) => input;\n'],
    ['lint/style/noNonNullAssertion', 'export const value = (input?: string) => input!.length;\n'],
  ])('exits 1 on %s', (rule, source) => {
    const { status, output } = check(source);

    expect(output).toContain(rule);
    expect(status).toBe(1);
  });
});
