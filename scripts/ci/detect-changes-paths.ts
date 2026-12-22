import { join } from 'node:path';
import { importClosure } from '../lib/import-closure.ts';
import { listFiles } from '../lib/walk.ts';

const REPOSITORY_ROOT = join(import.meta.dirname, '../..');
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.(?:test|spec)\.tsx?$/;
const TEST_DIRECTORIES: ReadonlySet<string> = new Set(['__tests__']);

const AI_ENTRY_POINTS: readonly string[] = [
  'app/api/ask/route.ts',
  'evals/ask/runner.ts',
  'features/ask/ui/InteractiveShell/ask-request.ts',
  'features/ask/ui/InteractiveShell/useAskStream.client.ts',
];

const AI_OWNED_DIRECTORIES: readonly string[] = [
  'app/api/ask/',
  'features/ask/',
  'lib/server/',
  'lib/agent/',
  'evals/ask/',
];

const AI_ROOT_DIRECTORIES: readonly string[] = [
  'app/api/ask/',
  'features/ask/server/',
  'features/ask/wire/',
  'lib/server/',
  'lib/agent/',
  'evals/ask/',
];

export const AI_MANUAL_PATHS: readonly string[] = [
  ...AI_OWNED_DIRECTORIES,
  '.github/workflows/ai-eval.yml',
];

function sourceFilesUnder(directory: string): string[] {
  return listFiles(join(REPOSITORY_ROOT, directory), {
    include: (name) => SOURCE_FILE.test(name) && !TEST_FILE.test(name),
    skipDirs: TEST_DIRECTORIES,
  }).map((file) => `${directory}${file}`);
}

export const AI_ROOTS: readonly string[] = [
  ...AI_ENTRY_POINTS,
  ...AI_ROOT_DIRECTORIES.flatMap(sourceFilesUnder),
];

const coveredByManualPath = (file: string): boolean =>
  AI_MANUAL_PATHS.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

export const AI_PATHS: readonly string[] = [
  ...AI_MANUAL_PATHS,
  ...importClosure(AI_ROOTS, REPOSITORY_ROOT).filter((file) => !coveredByManualPath(file)),
];

const CONTACT_REDIS_CONFIG = 'vitest.redis.config.ts';
const CONTACT_REDIS_TEST_DIRECTORIES = ['lib/', 'features/'];
const CONTACT_REDIS_TEST = /\.redis\.test\.ts$/;

const CONTACT_MANUAL_PATHS: readonly string[] = [
  'features/contact/server/',
  'features/contact/model/',
  'app/api/contact/',
  'app/api/contact-retry/',
  'tests/redis/',
  'tests/mocks/server-only.ts',
  CONTACT_REDIS_CONFIG,
  '.github/workflows/ci.yml',
  '.github/actions/setup/',
  'package.json',
  'pnpm-lock.yaml',
];

const CONTACT_ROOTS: readonly string[] = [
  CONTACT_REDIS_CONFIG,
  ...CONTACT_REDIS_TEST_DIRECTORIES.flatMap((directory) =>
    listFiles(join(REPOSITORY_ROOT, directory), { include: CONTACT_REDIS_TEST }).map(
      (file) => `${directory}${file}`,
    ),
  ),
];

const coveredByContactManualPath = (file: string): boolean =>
  CONTACT_MANUAL_PATHS.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

export const CONTACT_PATHS: readonly string[] = [
  ...CONTACT_MANUAL_PATHS,
  ...importClosure(CONTACT_ROOTS, REPOSITORY_ROOT).filter(
    (file) => !coveredByContactManualPath(file),
  ),
];

export const APP_PATHS: readonly string[] = [
  'app/',
  'components/',
  'features/',
  'design-system/',
  'lib/',
  'evals/',
  'content/',
  'public/',
  'next.config.ts',
  '.github/workflows/',
  '.github/actions/setup/',
  'lighthouserc.json',
  'lighthouserc.mobile.json',
  'scripts/gates/check-bundle-size.ts',
  'scripts/gates/server-trace.ts',
  'scripts/gates/check-route-js.ts',
  'scripts/gates/critical-bytes.ts',
  'scripts/gates/critical-bytes.budget.json',
  'scripts/gates/flight-payload.ts',
  'scripts/gates/flight-payload.budget.json',
  'scripts/ci/gates-runtime.ts',
  'scripts/ci/install-playwright-browsers.ts',
  'scripts/ci/wait-argos-reference.ts',
  'patches/',
  'playwright.config.ts',
  'instrumentation.ts',
  'instrumentation.test.ts',
  'mdx-components.tsx',
  'mdx-components.test.tsx',
  'vercel.json',
  'postcss.config.mjs',
  'tsconfig.json',
  '.nvmrc',
  '.npmrc',
  'pnpm-workspace.yaml',
  'tests/',
  'package.json',
  'pnpm-lock.yaml',
];

export const UI_PATHS: readonly string[] = [
  'app/',
  'components/',
  'features/',
  'design-system/',
  'lib/',
  'content/',
  'public/',
  'next.config.ts',
  'playwright.config.ts',
  'mdx-components.tsx',
  'mdx-components.test.tsx',
  'vercel.json',
  'postcss.config.mjs',
  'tsconfig.json',
  '.nvmrc',
  'patches/',
  'scripts/ci/install-playwright-browsers.ts',
  'scripts/ci/wait-argos-reference.ts',
  '.github/workflows/ci.yml',
  '.github/actions/setup/',
  'tests/visual/',
  'tests/e2e/',
  'pnpm-lock.yaml',
  ':(exclude)evals/**',
  ':(exclude)lib/env.test.ts',
];

export const IGNORED_PATHS: readonly string[] = [
  '.env.example',
  '.gitignore',
  '.gitleaks.toml',
  '.semgrepignore',
  'AGENTS.md',
  'ARCHITECTURE.md',
  'CLAUDE.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'DECISIONS.md',
  'LICENSE',
  'README.md',
  'REVIEW.md',
  'SECURITY.md',
  'STANDARDS.md',
  'biome.json',
  'commitlint.config.ts',
  'dependency-vetting.json',
  'knip.json',
  'next-env.d.ts',
  'stryker.config.d.mts',
  'stryker.config.mjs',
  'vitest.config.ts',
  'scripts/__tests__/',
  'scripts/lib/',
  'scripts/ci/ai-eval-hash.ts',
  'scripts/ci/ci-full-linux.ts',
  'scripts/ci/ci-full-run.ts',
  'scripts/ci/ci-full-stages.ts',
  'scripts/ci/ci-workflow.ts',
  'scripts/ci/free-port.ts',
  'scripts/e2e/',
  'scripts/fonts/',
  'scripts/baseline/',
  'scripts/vitals-report.ts',
  'scripts/gates/check-client-naming.ts',
  'scripts/gates/check-component-docs-coverage.ts',
  'scripts/gates/check-css-ownership.ts',
  'scripts/gates/check-dead-code.ts',
  'scripts/gates/check-dep-pinning.ts',
  'scripts/gates/check-dependency-vetting.ts',
  'scripts/gates/check-detect-changes-paths.ts',
  'scripts/gates/check-doc-drift.ts',
  'scripts/gates/check-doc-scripts.ts',
  'scripts/gates/check-gitleaks-fixture.ts',
  'scripts/gates/check-harness-size.ts',
  'scripts/gates/check-lockfile-trust.ts',
  'scripts/gates/check-mutation-changed.ts',
  'scripts/gates/check-mutation-kills.ts',
  'scripts/gates/check-mutation-weekly.ts',
  'scripts/gates/mutation-shard.ts',
  'scripts/gates/check-no-dashes.ts',
  'scripts/gates/check-section-order.ts',
  'scripts/gates/check-shell-dom-writes.ts',
  'scripts/gates/check-tool-pins.ts',
  'scripts/gates/check-semgrep-baseline.ts',
  'scripts/gates/check-semgrep-fixture.ts',
  'scripts/gates/check-test-integrity.ts',
  'scripts/ci/ci-full.ts',
  'scripts/gates/contrast-check.ts',
  'scripts/gates/contrast-check-var.test.ts',
  'scripts/gates/contrast-sage-border.test.ts',
  'scripts/gates/css-token-boundary.test.ts',
  'scripts/gates/lint-css-tokens.test.ts',
  'scripts/gates/lint-css-tokens-ordinal-names.test.ts',
  'scripts/gates/lint-css-tokens-primitive-colors.test.ts',
  'scripts/gates/lint-css-tokens-token-equal.test.ts',
  'scripts/gates/lint-css-tokens-tsx-colors.test.ts',
  'scripts/gates/lint-css-tokens-unused.test.ts',
  'scripts/gates/lint-css-tokens-wildcard-reset.test.ts',
  'scripts/ci/detect-changes-paths.ts',
  'scripts/ci/detect-changes.ts',
  'scripts/ci/doctor.ts',
  'scripts/ci/lighthouse-part.ts',
  'scripts/codegen/changelog-merge.ts',
  'scripts/codegen/decisions-archive.ts',
  'scripts/codegen/regenerate.ts',
  'scripts/codegen/decisions-index.ts',
  'scripts/codegen/discovery-copy.ts',
  'scripts/codegen/feature-map.ts',
  'scripts/codegen/generate-discovery-files.ts',
  'scripts/codegen/generate-sitemap-lastmod.ts',
  'scripts/codegen/generate-brand-icons.ts',
  'scripts/codegen/generate-og-image.ts',
  'scripts/gates/gitleaks-staged.ts',
  'scripts/gates/harness-size.json',
  'scripts/boundaries/',
  'scripts/gates/biome-counts.ts',
  'scripts/gates/check-comments.ts',
  'scripts/gates/check-ratchet.ts',
  'scripts/gates/manifest.ts',
  'scripts/gates/ratchet.json',
  'scripts/gates/ratchet.ts',
  'scripts/gates/unit-suite-counts.ts',
  'scripts/ci/high-risk-paths.ts',
  'scripts/ci/indexnow-ping.ts',
  'scripts/ci/verify.ts',
  'scripts/ci/verify-push.ts',
  'scripts/gates/lint-css-tokens.allowlist.json',
  'scripts/install/prepare-hooks.ts',
  'scripts/gates/lint-css-tokens.ts',
  'scripts/gates/measure-semgrep-fp.ts',
  'scripts/gates/run-semgrep.ts',
  'scripts/gates/stryker-canary.config.d.mts',
  'scripts/gates/stryker-canary.config.mjs',
  'scripts/gates/stryker-changed.config.mjs',
  'scripts/gates/stryker-shard.config.mjs',
  'scripts/codegen/sync-changelog.ts',
  'scripts/eval/empty-module.ts',
  'scripts/eval/tsconfig.eval.json',
  'scripts/gates/validate-content.ts',
];
