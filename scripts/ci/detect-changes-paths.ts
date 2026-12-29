import { join } from 'node:path';
import { trackedFiles } from '../lib/git.ts';
import { importClosure } from '../lib/import-closure.ts';
import { listFiles } from '../lib/walk.ts';
import { AI_EVAL_PROMPT_BASELINE } from './ai-eval-inputs.ts';

const REPOSITORY_ROOT = join(import.meta.dirname, '../..');
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.(?:test|spec)\.tsx?$/;
const UNIT_TEST_FILE = /\.test\.tsx?$/;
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
  'scripts/eval/',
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
  'scripts/ci/ai-eval-markers.sh',
  '.nvmrc',
  'tsconfig.json',
  AI_EVAL_PROMPT_BASELINE,
];

function sourceFilesUnder(directory: string, excluded: RegExp): string[] {
  return listFiles(join(REPOSITORY_ROOT, directory), {
    include: (name) => SOURCE_FILE.test(name) && !excluded.test(name),
    skipDirs: TEST_DIRECTORIES,
  }).map((file) => `${directory}${file}`);
}

export const AI_ROOTS: readonly string[] = [
  ...AI_ENTRY_POINTS,
  ...AI_ROOT_DIRECTORIES.flatMap((directory) => sourceFilesUnder(directory, TEST_FILE)),
];

const coveredBy = (paths: readonly string[], file: string): boolean =>
  paths.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

export const AI_PATHS: readonly string[] = [
  ...AI_MANUAL_PATHS,
  ...importClosure(AI_ROOTS, REPOSITORY_ROOT).filter((file) => !coveredBy(AI_MANUAL_PATHS, file)),
];

const CONTACT_REDIS_CONFIG = 'vitest.redis.config.ts';
const REDIS_SUITE_PATHSPEC = '*.redis.test.ts';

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
  'pnpm-workspace.yaml',
];

const CONTACT_ROOTS: readonly string[] = [
  CONTACT_REDIS_CONFIG,
  ...trackedFiles([REDIS_SUITE_PATHSPEC], { cwd: REPOSITORY_ROOT }),
];

export const CONTACT_PATHS: readonly string[] = [
  ...CONTACT_MANUAL_PATHS,
  ...importClosure(CONTACT_ROOTS, REPOSITORY_ROOT).filter(
    (file) => !coveredBy(CONTACT_MANUAL_PATHS, file),
  ),
];

const APP_MANUAL_PATHS: readonly string[] = [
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
  'scripts/gates/check-process-shim.ts',
  'scripts/gates/process-shim-reads.ts',
  'scripts/gates/check-route-js.ts',
  'scripts/gates/critical-bytes.ts',
  'scripts/gates/critical-bytes.budget.json',
  'scripts/gates/flight-payload.ts',
  'scripts/gates/flight-payload.budget.json',
  'scripts/ci/gates-runtime.ts',
  'scripts/ci/install-playwright-browsers.ts',
  'scripts/ci/lighthouse-ci.ts',
  'scripts/ci/lighthouse-part.ts',
  'scripts/ci/reuse-plan.ts',
  'scripts/lib/reuse-inputs.ts',
  'scripts/ci/wait-argos-reference.ts',
  'patches/',
  'playwright.config.ts',
  'instrumentation.ts',
  'instrumentation.test.ts',
  'instrumentation-client.ts',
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

const VISUAL_ROOTS: readonly string[] = [
  'app/',
  'components/',
  'features/',
  'design-system/',
  'lib/',
  'content/',
  'tests/e2e/',
  'tests/visual/',
  'next.config.ts',
  'instrumentation.ts',
  'instrumentation-client.ts',
  'mdx-components.tsx',
  'playwright.config.ts',
  'scripts/ci/install-playwright-browsers.ts',
  'scripts/ci/wait-argos-reference.ts',
];

const BROWSER_ROOTS: readonly string[] = [
  ...VISUAL_ROOTS,
  'tests/inp/',
  'tests/a11y/',
  'scripts/ci/lighthouse-ci.ts',
  'scripts/ci/lighthouse-part.ts',
];

const importsOutside = (paths: readonly string[], roots: readonly string[]): string[] =>
  importClosure(
    roots.flatMap((root) => (root.endsWith('/') ? sourceFilesUnder(root, UNIT_TEST_FILE) : [root])),
    REPOSITORY_ROOT,
  ).filter((file) => !coveredBy(paths, file));

export const APP_PATHS: readonly string[] = [
  ...APP_MANUAL_PATHS,
  ...importsOutside(APP_MANUAL_PATHS, BROWSER_ROOTS),
];

const UI_MANUAL_PATHS: readonly string[] = [
  'app/',
  'components/',
  'features/',
  'design-system/',
  'lib/',
  'content/',
  'public/',
  'instrumentation-client.ts',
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

export const UI_PATHS: readonly string[] = [
  ...UI_MANUAL_PATHS,
  ...importsOutside(UI_MANUAL_PATHS, VISUAL_ROOTS),
];

export const IGNORED_PATHS: readonly string[] = [
  '.agents/skills/semgrep/agents/openai.yaml',
  '.claude/settings.json',
  '.codex/rules/merge.rules',
  '.github/CODEOWNERS',
  '.github/claude-review-prompt.md',
  '.github/codeql/codeql-config.yml',
  '.github/dependabot.yml',
  '.github/pull_request_template.md',
  '.husky/commit-msg',
  '.husky/pre-commit',
  '.husky/pre-push',
  '.semgrep/owasp-top-ten.yml',
  '.semgrep/secrets.yml',
  '.vscode/extensions.json',
  'docs/decisions/archive-manifest.txt',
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
  'stryker-compare.config.mjs',
  'stryker.config.d.mts',
  'stryker.config.mjs',
  'vitest.config.ts',
  'scripts/__tests__/',
  'scripts/lib/',
  'scripts/ci/ai-eval-hash.ts',
  'scripts/ci/ai-eval-inputs.ts',
  'scripts/ci/bump-tool.ts',
  'scripts/ci/ci-full-linux.ts',
  'scripts/ci/ci-full-reaper.ts',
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
  'scripts/gates/check-doc-paths.ts',
  'scripts/gates/check-doc-scripts.ts',
  'scripts/gates/check-gitleaks-fixture.ts',
  'scripts/gates/check-harness-size.ts',
  'scripts/gates/check-lockfile-trust.ts',
  'scripts/gates/check-mutation-changed.ts',
  'scripts/gates/check-mutation-kills.ts',
  'scripts/gates/check-mutation-weekly.ts',
  'scripts/gates/compare-mutants.ts',
  'scripts/gates/literal-glob.mjs',
  'scripts/gates/seeded-faults.ts',
  'scripts/gates/mutation-changed-load-time.ts',
  'scripts/gates/mutation-changed-part.ts',
  'scripts/gates/mutation-changed-plan.ts',
  'scripts/gates/mutation-changed-split.ts',
  'scripts/gates/mutation-changed-verdict.ts',
  'scripts/gates/mutation-shard.ts',
  'scripts/gates/blind-fixtures.ts',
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
  'scripts/ci/pnpm-settings-lines.ts',
  'scripts/ci/doctor.ts',
  'scripts/codegen/changelog-merge.ts',
  'scripts/codegen/decisions-archive.ts',
  'scripts/codegen/decisions-presence.ts',
  'scripts/codegen/regenerate.ts',
  'scripts/codegen/decisions-index.ts',
  'scripts/codegen/discovery-copy.ts',
  'scripts/codegen/feature-map.ts',
  'scripts/codegen/generate-discovery-files.ts',
  'scripts/codegen/generate-github-city.ts',
  'scripts/codegen/generate-city-shaders.ts',
  'scripts/codegen/minify-glsl.ts',
  'scripts/codegen/generate-sitemap-lastmod.ts',
  'scripts/codegen/generate-brand-icons.ts',
  'scripts/codegen/generate-og-image.ts',
  'scripts/codegen/generate-prompt-baseline.ts',
  'scripts/codegen/next-client-router.ts',
  'scripts/ci/hash-word.ts',
  'scripts/codegen/og-image-record.json',
  'scripts/codegen/og-image-record-pt.json',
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
  'scripts/ci/menu-shots-freshness.ts',
  'scripts/menu-shots/publish.ts',
  'scripts/menu-shots/run.ts',
  'scripts/ci/verify.ts',
  'scripts/ci/verify-push.ts',
  'scripts/ci/verify-staged.ts',
  'scripts/ci/staged-tests.ts',
  'scripts/gates/lint-css-tokens.allowlist.json',
  'scripts/install/prepare-hooks.ts',
  'scripts/gates/lint-css-tokens.ts',
  'scripts/gates/measure-semgrep-fp.ts',
  'scripts/gates/run-semgrep.ts',
  'scripts/gates/stryker-canary.config.d.mts',
  'scripts/gates/stryker-canary.config.mjs',
  'scripts/gates/stryker-changed.config.mjs',
  'scripts/gates/stryker-measured-runner.ts',
  'scripts/gates/stryker-shard.config.mjs',
  'scripts/codegen/sync-changelog.ts',
  'scripts/gates/validate-content.ts',
];

const NO_JOB_PATTERNS: readonly RegExp[] = [
  /^docs\/.+\.md$/,
  /^docs\/figures\/[a-z]+(?:-[a-z]+)*\.svg$/,
  /^__tests__\/.+\.(?:tsx?|json|txt)$/,
  /^\.agents\/skills\/.+\.md$/,
  /^\.claude\/(?:agents|rules)\/.+\.md$/,
];

const CLASSIFIED_PATHS: readonly string[] = [
  ...AI_PATHS,
  ...APP_PATHS,
  ...UI_PATHS,
  ...CONTACT_PATHS,
  ...IGNORED_PATHS,
];

export const isClassified = (file: string): boolean =>
  coveredBy(CLASSIFIED_PATHS, file) || NO_JOB_PATTERNS.some((pattern) => pattern.test(file));
