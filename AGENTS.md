# AGENTS.md

Instructions for any coding agent working in this repository.
Read it first.
`STANDARDS.md` holds the engineering rules by chapter, `ARCHITECTURE.md` the system design, `DECISIONS.md` the generated index of the decision log (check its locked and rejected list before proposing anything it may have rejected; the entries live in `docs/decisions/`, the standing decisions in `docs/adr/`), `REVIEW.md` what a review reports and skips, and `docs/handbook/lessons.md` numbered rules from past review findings and CI reds.
Follow all of them.

## Project

**erikunha.dev**: personal portfolio with a Matrix/brutalist terminal aesthetic. The homepage composes terminal-module sections plus a footer. `/summary`, `/cv`, `/links`, `/links/en`, the `/pt` twins and `/design-system/*` are separate routes.

Cross-cutting concerns beat local optimization.
Performance, WCAG 2.2 AA and security apply to every change, not as later phases.
"It is only one consumer" is not a YAGNI argument here.
Read `ARCHITECTURE.md` before proposing infrastructure changes.
If a request conflicts with a budget or gate, say so before complying.

## Commands

| Command                                  | Purpose                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build`                | Development server / production build                                                         |
| `pnpm test`                              | Vitest unit tests in three projects; `pnpm test:fast` runs `unit-node` and `unit-dom`, and `pnpm test:node`, `pnpm test:dom` and `pnpm test:policy` run one |
| `pnpm test:e2e`                          | Playwright: observability smoke, a11y scan, contact and ask journeys, visual regression       |
| `pnpm check` / `pnpm check:fix`          | Biome lint and format check / auto-fix                                                        |
| `pnpm typecheck`                         | TypeScript strict check                                                                       |
| `pnpm validate-content`                  | Zod schema validation of `content/*.ts`                                                       |
| `pnpm ci:local` (alias of `pnpm verify`) | The steps CI's `quality-fast` job runs, in parallel with one table (`--concurrency <n>`, `--verbose`), then, when they all pass, tests with coverage thresholds (`scripts/gates/manifest.ts` lists the steps). A failed step prints its next step |
| `pnpm verify:static` | The static steps of `pnpm verify` alone, in seconds. Run it after each edit; it does not clear a push |
| `pnpm ci:full [--base <ref>] [--from <stage>] [--only <stages>] [--keep-going] [--list] [--linux[=gate\|changed\|all]]` | Runs every check CI runs, one stage at a time, before the push. It starts with `ci:local`, then runs commitlint over base..HEAD, the gitleaks self-test and history scan, audit, tool pins, the mutation canary, the Semgrep self-test, false-positive baseline and findings baseline (the version `ci.yml` pins, run through `uvx` or `pipx` when the installed one differs), build, the bundle, route-JS, critical-bytes and flight-payload gates, a11y, every Playwright project, the visual specs on chromium and Lighthouse desktop and mobile with no upload. Each stage runs with the workflow `env:` of the CI jobs it mirrors. It stops at the first failure and ends with a table of passed, failed and not-run (the paid evals and the GitHub-only jobs are listed not-run with their reason). `--linux` adds Linux e2e stages, each a `docker run` of the `mcr.microsoft.com/playwright` image the lockfile pins: `gate` runs the specs that failed on Linux before, `changed` (a bare `--linux`) adds the specs changed since the merge base, `all` runs the full matrix. Exit 0 every stage passed; 1 a stage failed; 2 bad arguments; 3 a stage did not run (a missing binary, a Semgrep version other than the pin with neither `uvx` nor `pipx` to run it, no Docker for `--linux`) |
| `pnpm bundle-check`                      | Exact gzip byte sum of every client chunk against the 220KB cap (duplicates count)            |
| `pnpm route-js-check`                    | Per-route first-load JS gate (needs a build)                                                  |
| `pnpm gates:critical-bytes`              | Per-route document and render-blocking CSS brotli bytes against the round-trip cliffs (needs a build) |
| `pnpm gates:flight-payload`              | Brotli bytes of the RSC flight payload inlined in the `/` and `/pt` documents against a committed budget (needs a build) |
| `pnpm gates:runtime [--skip-build]`      | Build, server on `PORT` or a free port, advisory Lighthouse, blocking axe and Chromium e2e    |
| `pnpm lhci` / `pnpm lhci:mobile`         | Lighthouse CI locally, desktop / mobile                                                       |
| `pnpm check:doc-drift`                   | Marked `ARCHITECTURE.md` paths exist, and every `pnpm` script a doc names is in `package.json` |
| `pnpm decisions:index` / `pnpm check:decisions-index` | Regenerates `DECISIONS.md` (at most 60 KB) from `docs/decisions/YYYY-MM.md` and `docs/adr/`; the check fails on a missing entry, a stale anchor, an ADR link to no entry or a stale index |
| `pnpm check:shell-dom-writes`            | No imperative DOM write in `features/ask/ui/InteractiveShell/` outside the placeholder typewriter |
| `pnpm check:css-ownership`               | Every `.hero-*` selector rule lives in `features/home/hero/ui/hero.css` (hero `@keyframes` may stay elsewhere), and no selector is declared by a second stylesheet or twice ungrouped in one |
| `pnpm check:ratchet`                     | The counts in `scripts/gates/ratchet.json` (boundary edges, gates without a seeded violation, test comments, and the Biome counts of unnamed numbers, function limits and `void` promises in production code) may only fall; a count that fell must be lowered there |
| `pnpm check:comments`                    | No comment in production code, scripts or configs except a machine directive (`biome-ignore`, `behavioral-test-allow`, `@ts-*`, shebang, triple-slash); test comments are a ratchet count |
| `pnpm boundaries:report`                 | Lists every import edge that breaks the target layout of ADR 0001 and 0002, by rule |
| `pnpm check:no-dashes`                   | No em or en dash in any tracked text file; the `next dev` block of this file is the one exception |
| `pnpm lint:semgrep`                      | Pinned Semgrep scan with a SARIF report; run it locally only when asked (the `semgrep` skill). CI blocks on new findings through `lint:semgrep:baseline` |
| `pnpm lint:semgrep:baseline`             | The CI gate: scans, then compares findings with `tests/fixtures/semgrep/baseline.json` by rule, path and matched code, not line. Exit 1 lists new findings; fixed ones are reported. `-- --update --why <reason>` rewrites the baseline and keeps entries the scan could not show are gone |
| `pnpm test:mutation`                     | Stryker mutation run with static mutants ignored; weekly in CI as 16 shards (a PR runs `check:mutation-dry-run`, `check:mutation-changed`, and `check:mutation-canary` only when the runner surface changed)                                   |
| `pnpm check:mutation-dry-run`            | Stryker's initial test run over the whole suite in its own sandbox and worker pool; names each test that fails there before the weekly run (about 5 minutes) |
| `pnpm check:mutation-changed [--base <ref>]` | Scores up to six changed source files against the per-file `thresholds.break` floor. The default base is `origin/main`. A changed or deleted colocated test selects its surviving source. Exit 0 means the selected files passed or have no mutants, 1 means a completed score failed, and 2 means the run could not be verified. See `docs/07-workflows.md` for file selection and reports. |
| `pnpm check:mutation-weekly --job-result <result> [--expect <n>] [--out <file>] <reports>` | Judges the weekly shard reports as one score. Exit 1 when the job did not succeed, a report is missing or unreadable, none is scoreable or the score is under `thresholds.break`; exit 2 when two reports hold one source |
| `pnpm mutation:shard <index> <count>`    | Prints the JSON list of source files the weekly shard `<index>` mutates |
| `pnpm check:test-integrity`              | Fails a focused test (`.only`), a test body with no assertion, and a skip with no reason string |
| `pnpm regenerate`                        | Rewrites every generated text file that needs no build (decision index, changelog, `llms.txt`, sitemap dates, `docs/generated`). Run it before a commit and after a conflict in one of them |
| `pnpm changelog:sync`                    | Regenerates the design-system changelog page from `(design-system)`-scoped commits             |
| `pnpm ask:eval`                          | `/api/ask` product eval; run after editing its corpus, calibration, runner, system prompt or the facts (`content/ask-facts.ts`) the prompt renders (see the `ai-eval-update` skill) |

## Done means verified

- Before claiming done, fixed or passing, run `pnpm typecheck && pnpm test --run && pnpm build`, read the output and cite it. "Should pass" is not evidence.
- Before opening a PR run `pnpm ci:full`.
  It runs every check CI runs, in sequence, and its table says which it did not run.
  Never run its stages in parallel.
  For a docs-only change `pnpm ci:local` is enough.
  A change to an e2e spec or to what a WebKit spec exercises (layout, focus, motion, a drawer or dialog) also needs `pnpm ci:full --linux`: macOS WebKit passes specs that Linux WebKit fails.
  CI stays the authoritative gate.
- After fixing a finding, re-run the checks that cover the affected files.
- A gate measures a real property.
  Fix the property, never the gate: no audit set to `"off"`, lowered threshold, ignore-list entry, or code wrapped to hide it from the checker.
  The one acceptable gate edit corrects an assertion that fires on the ideal state.
  A gate you cannot fix in scope gets escalated with root cause, options and the minimum change, not merged suppressed.
- A fix needs: the root cause in one sentence before code; the same pattern searched across the codebase; no deferred debt (inherent limits go in the decision log, `docs/decisions/`); the measured property re-checked, with the before and after in the commit body.
- Tests come first for new files, functions and scripts: write the failing test, watch it fail, make it pass. Assertions observe behavior, never source text. A claim of the form "held by X" is honest only after you break the property and watch X fail.
- A test for a change asserts the new state: what is there now (the new item, value, layout or behaviour).
  It never asserts that the previous state is gone.
  Absence is asserted only when absence is itself the required behaviour (no secret in a response, no JobPosting in the JSON-LD, a gate refusing bad input).
- While fixing a defect, never edit an existing test to make it pass: add a new test file for the regression and change the source. If an existing test is wrong, say why in the change that edits it.

## Stack (locked)

- Next.js 16 App Router, React 19, TypeScript strict, Biome, pnpm. Node `^22.22.2 || ^24.15.0 || >=26.0.0` (`.nvmrc` pins the version to develop on), pnpm 10 or newer.
- CSS: Tailwind v4 with tokens as custom properties in `app/css/theme.css`. No Style Dictionary, CSS modules, CSS-in-JS, or PostCSS plugin besides `@tailwindcss/postcss`.
- Vercel (Fluid Compute, Node runtime), Upstash Redis (rate limit, KV log), Resend (contact mail).
- `/api/ask`: AI SDK v7 (`streamText`) through the Vercel AI Gateway, model `anthropic/claude-haiku-5.5` from `features/ask/server/model.ts` with thinking disabled and no sampling parameters, ephemeral prompt cache via `providerOptions.anthropic.cacheControl` on the system `instructions`.
  Needs `AI_GATEWAY_API_KEY` (OIDC on Vercel).
- Tests: Vitest (a `unit-dom` project on jsdom for `*.test.tsx` and `*.dom.test.ts`, a `policy` project for `__tests__/meta`, `__tests__/ci` and `scripts/__tests__`, a `unit-node` project for the rest), Playwright (chromium, chromium-mobile, webkit-desktop, webkit-mobile, and their four `-components` projects, all gated in CI; the visual spec runs on chromium and chromium-mobile and also uploads to Argos), axe-core, Lighthouse CI, Stryker (weekly).
- Packages: pnpm only, never npm or yarn.
  The lockfile is the source of truth; CI installs with `--frozen-lockfile`.
  Bump with `pnpm up --latest`, except `zod` (`~`-pinned, patch-only: its minor bumps break inference; `check-dep-pinning` rejects exact pins for stable versions) and `typescript` (held at 6.x because Stryker needs the TS JS API that TS7 removed; `--latest` rewrites a pin too; held by `__tests__/stryker-typescript-api.test.ts`).
  A new direct dependency also needs a purpose and license entry in `dependency-vetting.json`, or `check:dependency-vetting` fails.

## Budgets

Lighthouse (`lighthouserc.json`, `lighthouserc.mobile.json`), `pnpm route-js-check` and axe enforce the budgets.
`__tests__/lighthouse-budgets.test.ts` fails when a Lighthouse assertion is lowered, warned or turned off.
The Lighthouse INP audit is off, because navigation-mode Lighthouse has no interaction to time.
INP is held by the lab guard `tests/inp/inp.spec.ts` (the `performance-mobile` job, Chromium): it drives the shell input, the MOTION toggle (top bar and drawer), the section menu, the contact fields and the mixer knob with real input events on the production build at the mobile Lighthouse CPU slowdown (4x), reads Event Timing, and fails when the 98th percentile interaction of any control is 200ms or more.
The shell input keystroke check in `tests/e2e/journeys/cross-cutting.spec.ts` and the streaming-answer check in `tests/e2e/journeys/shell-stream-responsiveness.spec.ts` stay as finer guards.
Never disable a gate to merge.

`ARCHITECTURE.md` section 3 holds the per-route and global JS numbers and the framework floor. `bundle-check` cannot see a per-route regression. A framework bump moves the floor: re-measure it and change floor and total together.

## Rendering model

- Default is React Server Components with static generation; static sections ship zero JS.
- Client islands by exception (the list is in `ARCHITECTURE.md` section 3). A `'use client'` file is named `*.client.ts(x)` or lives under a `client/` directory; Next's `error.tsx` and `global-error.tsx` are the exceptions (`pnpm check:client-naming`).
- Hero identity is static server-rendered text; only the About role word animates.
- The hero boot loop mutates `textContent` through refs, never per-keystroke `useState`: per-state re-renders tank INP (`features/home/hero/ui/HeroBootAnimation/HeroBootAnimation.test.tsx`). The shell's streaming answer renders through React with rAF-coalesced state (`STANDARDS.md` chapter 1).

## Look and content

- Pure black background (`#000000`), signal green (`#00FF41`, the `accent` role, `text-(color:--color-accent)`) for headings, accents and large text.
  Body text is the `text` role (`#E6FFE6`, `text-(color:--color-text)`); the signal never colors paragraph text, because the design rule reserves it for headings, accents and large text.
- JetBrains Mono everywhere (self-hosted through `next/font/local`); `h1` alone is Inter 900 via `--font-display`. 1px borders, no radius above 2px.
- CRT effects (scanlines, mask, grain, beam, flicker, phosphor shadow) stay at dialed-back opacity and are all off while the MOTION switch is off (`body[data-motion="reduce"]`); the operating system preference is not read (the one exception is the no-script block in `animations.css`, where no switch can load), and a first visit starts with motion on.
  Do not remove existing motion (typing, Matrix Rain, boot, CRT, blink).
- Copy lives in `content/*.ts` (typed, Zod-validated at build, English and pt-BR). Never inline user-facing copy in JSX. A change to a section lands in every variant of it (mobile, tablet, placeholder, noscript, MOTION off, print, design-system demos, tests): grep the old copy.
- Out of scope unless asked: locales beyond pt-BR and EN, light theme, blog or MDX engine, analytics beyond Vercel Web Analytics, Speed Insights and the first-party field vitals at `/api/vitals` (`docs/decisions/2026-11.md`, 2026-11-24), auth, accounts, comments, a CMS.
  Rejected earlier (`DECISIONS.md` lists them, and `docs/adr/0018-scope-and-rejected-technologies.md` holds the record): GraphQL, Cloudflare Workers, multi-region deploy, Sentry by default, CAPTCHA on the contact form, per-section routes, a state management library.

## Code and docs style

- No magic values: name every unexplained literal as a `const`, enum, union or interface. Tests are exempt.
- Source is bare. The only comments are machine directives (`biome-ignore`, `behavioral-test-allow`, `@ts-*`, shebangs, triple-slash). A `biome-ignore` reason says why the rule is wrong here.
- One discriminator for every word you write (comments, docs, ADR bullets, PR bodies): does a gate already state this (compiler, type, test, lint rule, CI check)?
  If yes, delete it; prose that restates a gate is a second copy that drifts.
  If no, it is a decision: record it once in the cheapest durable place (a `biome-ignore` reason, the decision log, the commit body, a test's failure message).
- A decision is one dated bullet with a reversibility note, at the top of its month file in `docs/decisions/`; then `pnpm decisions:index` regenerates `DECISIONS.md`. A decision that a gate, a stack lock or a rejection depends on is an ADR in `docs/adr/`. Docs, diagrams and screenshots that describe a change are updated in the same commit.
- No em or en dashes anywhere.

## Skill dispatch

Repository skills live in the canonical skills directory, one directory each with a `SKILL.md`. A skill supplies the method for one surface. Read its trigger before running it, and skip a skill that does not apply.

| Trigger | Skill |
| ------- | ----- |
| A plan adds a client island or dependency, touches the API surface, or could move a budget | `plan-review` |
| A performance gate fails, or a client change may cost JS | `perf-budget` |
| A change may move a screenshot baseline (color, layout, typography, spacing) | `visual-baseline-regen` |
| Routes, identity copy or metadata change, or the Lighthouse SEO score drops | `seo-discovery` |
| The ask eval corpus, calibration, runner or system prompt changes | `ai-eval-update` |
| The owner asks for static analysis of the diff | `semgrep` |

A review of a diff follows `REVIEW.md` and runs every matching repository skill. A skill never decides the verdict on its own.

## Git and pull requests

- Commits are `type(scope): subject`; scope (feature area such as hero, shell, contact, ci) is required and commitlint enforces it. One logical unit per commit. No `Co-Authored-By` or attribution lines.
- Stage with `git add <file>` or `git add -u`, never `git add .`, `-A` or `--all`.
- `.env.example` is the only environment file the repository tracks.
  Every other env shape (`.env`, `.env.production`, `production.env`) and every credential file (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `*credentials*.json`) is ignored.
  `__tests__/meta/gitignore-env-files.test.ts` asserts that no such path is tracked and that none was ever committed on any branch.
- Hooks: pre-commit runs Biome on the staged files and `gitleaks git --staged` (fails closed without the binary; `brew install gitleaks`), commit-msg runs commitlint, pre-push runs the full verify and requires a `<type>/<description>` branch name.
  Never push to `main` directly (pre-push blocks the ref); land through a PR.
  Only an emergency revert uses `--no-verify`.
- For `refactor/whole-codebase-final`, follow [ADR 0024](docs/adr/0024-refactor-delivery.md). Commit each reviewed milestone on that branch with tests and documentation. Run local CI before each push. Report checkpoints as partial until M17. Run combined checks and fix CI/CD issues at M17 before the single PR to `main`.
- Any other feature too big for one PR gets an integration branch `feat/<feature>` and sub-PRs from `feat/<feature>-<part>` into it; the final PR to `main` notes it was reviewed incrementally.
- No PR until tests, perf gates and baselines have run on a locked design. Fill every section of `.github/pull_request_template.md`; never write a body from scratch.
- A change that moves a screenshot baseline regenerates it in the same PR: `tests/visual/visual.spec.ts` and `tests/e2e/layout/design-system-components.spec.ts` baselines on darwin and linux. The `e2e-visual-chromium` job compares both on Linux, and `__tests__/meta/snapshot-orphans.test.ts` requires both files for every components capture on pushes and pull requests.
  The `visual-baseline-regen` skill holds the procedure.
  Any color, layout, typography or spacing change counts.
- The visual comparison aligns the render with the baseline band by band before it counts pixels. A section that moves is a baseline to regenerate, not a tolerance to widen.
- After implementing a section or component, look at `pnpm dev` at 1280x720 and 375x812 in a real browser before writing or changing tests. Fix what looks wrong first.
- `claude-review` runs in CI only when an owner, member or collaborator comments `/claude-review`, and it is never a merge gate or an approver.
  `REVIEW.md` defines what blocks (correctness, security, accessibility, performance budget, test validity, spec or plan compliance) and what never does (style, naming).
- Every PR comment is a review thread on a file and line, never a timeline comment. Reply in the existing thread or create one with `commit_id`, `path` and `line`.
- Merge readiness: CI green, the Argos visual check approved, base contained, and a review has run against the pull request with every blocking finding answered.
  A pull request into `main` is reviewed, its Argos check approved and squash-merged by a human (the owner) in the browser; an agent prepares it (CI green, branch up to date with `main`) and never merges it.
  An agent may merge into a non-`main` integration branch once these hold.
- Emergency rollback: `vercel ls`, then `vercel promote <url>` (30s, no code change); or `git revert HEAD && git push --no-verify`.
  Verify with `curl -sL https://www.erikunha.dev/api/healthz | jq .sha`.
  `rollback-rehearsal.yml` rehearses the slow path weekly: it reverts the latest commit on `main` locally and runs typecheck, tests and build on the result.
  It never pushes, promotes or deploys.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
