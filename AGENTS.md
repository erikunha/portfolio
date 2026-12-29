# AGENTS.md

Instructions for any coding agent working in this repository. This file is always read. Everything else is read when [Read when](#read-when) says so.

## Project

**erikunha.dev**: personal portfolio with a Matrix/brutalist terminal aesthetic. The homepage composes terminal-module sections plus a footer. `/summary`, `/cv`, `/privacy`, `/links`, `/links/en`, the `/pt` twins and `/design-system/*` are separate routes.

Performance, WCAG 2.2 AA and security apply to every change, not as later phases.
Cross-cutting concerns beat local optimization, and "it is only one consumer" is not a YAGNI argument here.
If a request conflicts with a budget or gate, say so before complying.

## Read when

| Before you | Read |
| --- | --- |
| edit any file | every `.claude/rules/*.md` whose `paths:` list matches it, whatever agent you are |
| change code, content, styles, tests, dependencies or docs | the `STANDARDS.md` chapter for each subject: 1 rendering, imports and where code goes, 2 API boundary, 3 performance, 4 testing, 5 dependencies, 6 content and types, 7 CSS, 8 accessibility, 9 security and privacy, 10 docs and decisions, 11 developer tooling, 12 design system, 13 TypeScript and code shape |
| change anything | the task index at the top of `docs/handbook/lessons.md`, then the lessons in each group that matches |
| add or move a route, island, store, cache, section or infrastructure | the `ARCHITECTURE.md` section it touches (3 for islands and budgets, 5 for the variants of a section) |
| propose a technology or reverse a choice | the locked and rejected lists in `DECISIONS.md` |
| touch a JavaScript, Lighthouse or INP budget | `ARCHITECTURE.md` section 3 and `docs/08-performance-and-accessibility.md` |
| open, review or merge a pull request | `REVIEW.md`, `CONTRIBUTING.md`, `docs/handbook/review-merge-release.md` |
| review a diff by hand | `docs/handbook/review-standard.md` |

Search `docs/decisions/`, `docs/plans/` and `docs/policy-test-ledger.md`. Read one whole only when it is the task.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` / `pnpm build` | Development server / production build |
| `pnpm test` / `pnpm test:fast` | All Vitest projects / without the `policy` project |
| `pnpm test:e2e` | Playwright |
| `pnpm check` / `pnpm check:fix` | Biome lint and format check / auto-fix |
| `pnpm typecheck` | TypeScript strict check |
| `pnpm verify:staged --plan` | Preview the staged paths and their related Vitest files |
| `pnpm verify:staged` | Run the commit hook checks on an isolated copy of the index |
| `pnpm verify:static` | Optional diagnostics for all static gates |
| `pnpm ci:local` (alias `pnpm verify`) | Static gates, then tests with coverage |
| `pnpm ci:full [--linux]` | Every CI check that runs locally, one stage at a time; after a red run, what failed runs first, `--fresh` ignores that |
| `pnpm regenerate` | Rewrites generated files. Run before a commit and after a conflict in one |
| `pnpm check:mutation-changed` | Mutation score of changed source files |

Every other command and flag: `docs/07-workflows.md`.

## Done means verified

This is the one list of what must be true before a change is called finished. Other files point here.

### Before committing

1. Stage only the intended paths. Read `git diff --cached --name-status` and `git diff --cached`. Run `pnpm verify:staged --plan` and inspect the selected test files.
2. Trace the behavior beyond imports. Search for consumers of changed names, old paths, selectors and data formats. Follow shared callers and check both sides of a contract. Include deletions, renames, dynamic imports, file readers, fixtures and generated outputs. An empty plan says only that Vitest found no related unit test.
3. Run the smallest extra checks that can expose each missed failure. The table gives examples. If coverage is missing, add a focused regression test. When selection is uncertain, name the uncertainty and choose a check that would detect the likely failure.
4. Review the staged diff again after fixes. Keep unrelated edits out of the evidence. For a partial commit, exercise the extra cases on the staged version in an isolated checkout. Repeat the plan if the index changes.

| When the change affects | Look beyond the import graph |
| --- | --- |
| A shared component, stylesheet or token | Find its pages, locales and interactive states. Run the affected Playwright cases, check accessibility and inspect the relevant captures. |
| A route, API response, cache or stored value | Find producers and consumers, including error, retry and stale data paths. Exercise the affected contract or integration tests. |
| A type, browser dependency or rendering boundary | Run `pnpm typecheck` for shared types. Build and measure affected routes when the change can move a runtime budget. |
| A script, hook, config or document | Find callers by command and path. Run the relevant fixture, policy test, generator check or `pnpm check:doc-drift`. |

The commit hook runs Biome, Gitleaks and changed or transitively related Vitest files on the Git index. It needs no AI service. Agents, including Codex Cloud, supply the extra checks above. A hook failure blocks the commit. Fix the cause and rerun the affected checks.

Before claiming done, fixed or passing:

- New behavior is covered by unit tests, and by e2e tests for what a visitor can see or do.
- After fixing a finding, re-run the checks that cover the affected files.
- Docs, diagrams and screenshots that describe the change are updated, and a search for each renamed or removed symbol, path and literal finds no stale hit.
- A decision the change makes is recorded in `docs/decisions/` (a standing or architecture one in `docs/adr/`) with how to undo it, and `pnpm decisions:index` has run, in the same commit.

Before opening a PR, or pushing a sub-PR for the first time, also:

- Review the whole branch for interactions across commits. Report the selected tests, extra checks and reasons, results and gaps in the PR. Keep local and hosted results separate.
- Leave the full suite and coverage to GitHub Actions. Local mirrors, including `pnpm ci:full`, are optional diagnostics on explicit request. If CI fails, reproduce the affected case locally, fix it and check the new revision in CI.
- A UI change is read in a real browser at 320, 375, 390, 412, 768, 1024 and 1280 wide ([method](docs/handbook/review-merge-release.md#the-responsive-critique-pass)).
- A visual change has regenerated baselines: darwin locally, linux from the CI dispatch.
- The design is locked, and any CI change the diff needs is in it.
- Read `git diff origin/main...HEAD` and fix what you find.
- Fill every section of the PR template, every statement true about the diff, with evidence for each claim: command output, the CI run or preview link, before and after captures for UI, bundle-size and Core Web Vitals deltas for performance.

Before merging, also:

- The base branch is contained, CI is green and the Argos visual check is approved.
- A review following `REVIEW.md` has run on the PR, and every finding is answered in its thread.
- A fixed finding or CI red that can repeat has a new rule in `docs/handbook/lessons.md`, in the same PR.

## How to work

- A gate measures a real property. Fix the property, never the gate: no audit set to `"off"`, lowered threshold, ignore-list entry, disabled gate, or code wrapped to hide it from the checker. The one acceptable gate edit corrects an assertion that fires on the ideal state. Escalate a gate you cannot fix in scope with root cause, options and the minimum change. Never merge it suppressed.
- A fix needs: the root cause in one sentence before code; the same pattern searched across the codebase; no deferred debt (inherent limits go in the decision log); the measured property re-checked, with before and after in the commit body.
- Test first for behavior: for a new function, script or behavior, write the failing test, watch it fail, make it pass. More testing rules: `.claude/rules/tests.md` and `STANDARDS.md` chapter 4.
- Look first for appearance: for the layout and look of a section or component, implement it, look at `pnpm dev` at 1280x720 and 375x812 in a real browser, fix what looks wrong, then write or change the tests and baselines that pin the look.
- While fixing a defect, never edit an existing test to make it pass: add a new test file for the regression and change the source. If an existing test is wrong, say why in the change that edits it.
- Every error you meet is yours to investigate: fix the cause, or say with evidence why it is out of scope.
- Stop only the process group you started, never a server by its port. Never run `git checkout`, `restore`, `reset` or `clean` on a tree another writer shares.

## Stack (locked)

- Next.js 16 App Router, React 19, TypeScript strict, Biome, pnpm, Node from `.nvmrc`.
- CSS: Tailwind v4 with tokens as custom properties in `app/css/theme.css`. No Style Dictionary, CSS modules, CSS-in-JS, or PostCSS plugin besides `@tailwindcss/postcss`.
- Vercel (Fluid Compute, Node runtime), Upstash Redis (rate limit, KV log), Resend (contact mail).
- `/api/ask`: AI SDK v7 (`streamText`) through the Vercel AI Gateway, model `anthropic/claude-haiku-5.5` from `features/ask/server/model.ts`, thinking disabled, no sampling parameters, ephemeral prompt cache via `providerOptions.anthropic.cacheControl` on the system `instructions`. Needs `AI_GATEWAY_API_KEY` (OIDC on Vercel).
- Tests: Vitest, Playwright, axe-core, Lighthouse CI, Stryker (weekly, and changed files in a pull request).
- pnpm only, never npm or yarn. CI installs with `--frozen-lockfile`. Dependencies take `^` ranges, the packages in `TILDE_REQUIRED` (`scripts/gates/check-dep-pinning.ts`) take `~`, and only a prerelease build takes an exact version. Bump with `pnpm up --latest`, except `zod`, and check that `--latest` did not turn a `~` into a `^`.

## Rules by topic

- Look and motion: do not remove existing motion.
- Copy lives in `content/*.ts` in English and pt-BR, never inline in JSX. A change to a section lands in every variant of it.
- Out of scope unless asked: locales beyond pt-BR and EN, light theme, blog or MDX engine, analytics beyond Vercel Web Analytics and the field vitals at `/api/vitals`, auth, accounts, comments, a CMS.
- No magic values: name every unexplained literal. Tests are exempt.
- A `biome-ignore` reason says why the rule is wrong here.
- No em or en dashes in commit messages or pull request text. `check:no-dashes` holds the tracked files.

## Skill dispatch

Repository skills live in the canonical skills directory, one directory each with a `SKILL.md`. Read a skill's trigger before running it, and skip one that does not apply.

| Trigger | Skill |
| ------- | ----- |
| A plan adds a client island or dependency, touches the API surface, or could move a budget | `plan-review` |
| A performance gate fails, or a client change may cost JS | `perf-budget` |
| A change may move a screenshot baseline (color, layout, typography, spacing) | `visual-baseline-regen` |
| Routes, identity copy or metadata change, or the Lighthouse SEO score drops | `seo-discovery` |
| The ask eval corpus, calibration, runner, system prompt or its facts (`content/ask-facts.ts`) change, or a module joins what the runner imports | `ai-eval-update` |
| The owner asks for static analysis of the diff | `semgrep` |

A review of a diff follows `REVIEW.md` and runs every matching repository skill. A skill never decides the verdict on its own.

## Git and pull requests

- Commits are `type(scope): subject` with a feature-area scope. One logical unit per commit. No `Co-Authored-By` or attribution lines.
- Stage with `git add <file>` or `git add -u`, never `git add .`, `-A` or `--all`.
- Never commit secrets or credential files. `.env.example` is the only environment file the repository tracks.
- Never read `.env`, `.env.local` or `.env.*.local`. `.env.example` lists the variables.
- Never push to `main` directly; land through a PR, a revert included. The ruleset refuses a direct push.
- A feature too big for one PR gets an integration branch `feat/<feature>` with sub-PRs from `feat/<feature>-<part>`. The final PR to `main` notes it was reviewed incrementally.
- A pull request into `main` is reviewed, its Argos visual check approved and squash-merged by a human (the owner) in the browser. An agent prepares it (CI green, up to date with `main`) and never merges it. An agent may merge into a non-`main` integration branch once CI is green, Argos is approved, the base is contained and every review finding is answered.
- Opening, reviewing, releasing and rolling back: `CONTRIBUTING.md` and `docs/handbook/review-merge-release.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
