# Static test triage

Some tests read the file system instead of exercising behavior.
They open a source, config, workflow or CSS file and assert on its text or on a list of files.
STANDARDS.md chapter 4 allows this only where the file itself is the artifact under test, and it requires a `behavioral-test-allow` tag.
This page sorts those tests by what they check and says where each check belongs long term.

## Finding them

Run from the repository root. Each command lists test files.

```sh
git grep -lE "readFileSync|readdirSync|readdir\(|readFile\(|lib/walk|behavioral-test-allow|ls-files" -- '*.test.ts' '*.test.tsx'
git grep -lE "readFileSync" -- '*.test.ts' '*.test.tsx'
git grep -lE "readdirSync|readdir\(" -- '*.test.ts' '*.test.tsx'
git grep -l "behavioral-test-allow" -- '*.test.ts' '*.test.tsx'
```

## Classes

| Class | Meaning |
| ----- | ------- |
| rule | Asserts a repository-wide rule or a documented claim by scanning files |
| layout contract | Asserts a CSS or layout property that jsdom cannot evaluate |
| artifact | The file is the thing under test (a workflow, manifest or config) |
| keep | The file access is test setup, not an assertion about source text |

jsdom is the simulated DOM that Vitest uses. It does not compute the CSS cascade or layout.

## Replacements

- A `scripts/gates` check runs in `pnpm verify` and reports a real property of the tree. It replaces a test that exists only to scan files.
- A browser e2e contract (Playwright, in `tests/`) reads computed style and geometry in a real engine.
- Keep means the test stays as it is.

## Groups

Groups follow the paths each test reads and its file name, not a line-by-line audit. A test that belongs elsewhere moves when its replacement exists.

| Group | Class | Typical tests | Replacement |
| ----- | ----- | ------------- | ----------- |
| Workflow and CI artifacts | artifact | `__tests__/ci/*`, `__tests__/ci/claude-review-ci.test.ts`, `evals/ask/publish-*.test.ts`, `scripts/__tests__/ci-*.test.ts` | A `scripts/gates` check that lints the workflow files. Keep each test until its check lands |
| CSS and layout contracts | layout contract | `__tests__/css/css-*.test.ts`, `__tests__/css/motion-*.test.ts`, `__tests__/css/viewport-tokens.test.ts`, component tests that read CSS | A browser e2e contract that reads computed style and geometry |
| Docs, claims and counts | rule | `app/_composition/SiteHome.section-counts.test.ts`, `__tests__/meta/design-system-doc-counts.test.ts`, `__tests__/meta/docs-*.test.ts`, `features/home/about/ui/About/About.scroll-regions.test.tsx`, `__tests__/*-claims.test.ts` | A `scripts/gates` check that compares the documented number or claim with its source |
| Config, manifests and repo rules | artifact | `__tests__/meta/*` (gitignore, pre-commit hook, layer direction, pnpm overrides), `__tests__/meta/release-age-*.test.ts`, `lib/env.test.ts` | A `scripts/gates` check on the manifest or config. Keep where the read is the only way to see the file |
| Script tests with file system fixtures | keep | `scripts/__tests__/check-*.test.ts`, `ci-full-*.test.ts`, `semgrep-*.test.ts`, `evals/ask/*.test.ts` | Keep. The read or write is setup for the script under test |
