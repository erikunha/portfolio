# Policy test ledger

Unit test files that read the repository instead of only running product code.
Scope: `__tests__/meta`, `__tests__/ci`, `__tests__/api`, `__tests__/css`, `scripts/__tests__`, the root of `__tests__` and the files the command names one by one, which moved from that root to sit beside their subject.
Every outcome that is not keep is a proposal.

## How the files are found

Run from the repository root. It prints 214, which is the number of rows below.

```sh
git grep -lE "readFile|readdir|globSync|ls-files|existsSync|listTrackedFiles|trackedFiles|process\.cwd\(\)|import\.meta\.(dirname|url)|__dirname|helpers/(components-css|css-rules|stylesheets|production-sources|e2e-spec-sources|modules|tailwind)|scripts/lib/(css-files|e2e-specs|git)|gates/manifest|lighthouserc|from .(\.\./)+[^ ]*\.(json|ya?ml)" -- '__tests__/meta/*.test.*' '__tests__/ci/*.test.*' 'scripts/__tests__/*.test.*' ':(glob)__tests__/*.test.*' '__tests__/api/*.test.*' ':(exclude)__tests__/api/error-day-index.test.ts' '__tests__/css/*.test.*' 'app/(en)/design-system/_components/ds-labelled-table-css.test.ts' 'app/(en)/design-system/design-system-prop-tables.test.ts' 'app/(en)/design-system/design-system-route-coverage.test.ts' 'app/_composition/browser-rum.test.ts' 'app/_composition/content-visibility.test.ts' 'app/api/mcp/mcp-route-location.test.ts' 'design-system/design-system-content-agnostic.test.ts' 'design-system/ds-dead-css.test.ts' 'features/chrome/nav-chrome-offsets.test.ts' 'features/motion/type-reveal-hydration.test.ts' 'features/motion/ui/CRTOverlay/crt-governor-css.test.ts' 'features/reading/reading-views.test.tsx' 'scripts/gates/contrast-check-var.test.ts' 'scripts/gates/contrast-sage-border.test.ts' 'scripts/gates/css-token-boundary.test.ts' 'scripts/gates/lint-css-tokens.test.ts' \
  | grep -vxF -f <(sed -n '/^<!-- excluded -->$/,/^<!-- end -->$/p' docs/policy-test-ledger.md | grep test) \
  | wc -l
```

The pattern is a text match, so it can miss a file that reads the repository through a helper it does not name.
The files below match it but read only their own fixtures or temporary directories, so they have no row.
This was judged from their read calls and titles, not from a full read.

<!-- excluded -->
__tests__/api/api-failure-envelope.test.ts
__tests__/meta/run-tmpdir.test.ts
__tests__/api/persisted-records-no-iphash.test.ts
__tests__/meta/stryker-typescript-api.test.ts
scripts/__tests__/baseline-artifact.test.ts
scripts/__tests__/check-bundle-size.test.ts
scripts/__tests__/check-dead-code.test.ts
scripts/__tests__/check-dep-pinning.test.ts
scripts/__tests__/check-dependency-vetting.test.ts
scripts/__tests__/check-detect-changes-paths.test.ts
scripts/__tests__/check-doc-scripts.test.ts
scripts/__tests__/check-lockfile-trust.test.ts
scripts/__tests__/check-mutation-changed-integrity.test.ts
scripts/__tests__/check-mutation-changed-outcomes-files.test.ts
scripts/__tests__/check-mutation-changed-outcomes.test.ts
scripts/__tests__/check-mutation-changed-report-contract.test.ts
scripts/__tests__/check-mutation-changed-sandboxes.test.ts
scripts/__tests__/check-mutation-changed-source-results.test.ts
scripts/__tests__/check-mutation-changed-viewer-ranges.test.ts
scripts/__tests__/check-mutation-weekly.test.ts
scripts/__tests__/check-no-dashes-bounds.test.ts
scripts/__tests__/check-no-dashes.test.ts
scripts/__tests__/check-ratchet.test.ts
scripts/__tests__/check-route-js.test.ts
scripts/__tests__/check-section-order-dom.test.ts
scripts/__tests__/check-section-order.test.ts
scripts/__tests__/check-semgrep-fixture.test.ts
scripts/__tests__/check-test-integrity.test.ts
scripts/__tests__/ci-full-linux-run.test.ts
scripts/__tests__/content-and-commit-gates.test.ts
scripts/__tests__/critical-bytes.test.ts
scripts/__tests__/detect-changes-ai-lock.test.ts
scripts/__tests__/detect-changes.parity.test.ts
scripts/__tests__/detect-changes.test.ts
scripts/__tests__/flight-payload.test.ts
scripts/__tests__/gate-negative-controls.test.ts
scripts/__tests__/git-lib.test.ts
scripts/__tests__/is-main.test.ts
scripts/__tests__/semgrep-lib.test.ts
scripts/__tests__/server-trace.test.ts
scripts/__tests__/sitemap-lastmod.test.ts
scripts/__tests__/verify-static-first.test.ts
<!-- end -->

## Outcomes

| Outcome | Files |
| --- | --- |
| keep | 202 |
| move to a tool | 6 |
| rewrite to an effect | 1 |
| remove | 1 |
| remove (case) | 4 |
| total | 214 |

`remove (case)` means that only the named cases repeat a gate and the rest of the file stays.
When unsure, the outcome is keep.
Keep rows were classified from titles and read calls, and their property text is the first describe and case title of the file.
No seeded violation was run: each one below is the command that should show it.
A case in a file that the gate manifest names as a fixture can go only if the rest of the file still proves that gate.

## Removed and moved tests

Commit `ce37cc7d` removed three test files and moved two.

| Earlier file | What holds its behaviour now |
| --- | --- |
| `__tests__/meta/budget-mock-factory.test.ts` | `__tests__/meta/owned-module-mocks.test.ts`, "keeps the unit suite on real modules". It refuses any mock of `features/ask/server/budget`, so a new export reaches every test. |
| `__tests__/meta/rate-limit-mock-helper.test.ts` | the same case, which refuses any mock of `lib/rate-limit/rate-limit`. |
| `__tests__/meta/home-ask-metrics-empty-cache.test.ts` | `app/_composition/AiMetricsSection/AiMetricsSection.empty-cache.test.ts`, the same two cases over the real metrics read and a fake Redis. |
| `__tests__/meta/home-measured-cache.test.ts` | moved to `features/measured/ui/home-measured-cache.test.ts`. |
| `scripts/__tests__/ask-eval-report.test.ts` | moved to `evals/ask/report.test.ts`. |

## Ledger

| File | Property held | Outcome | Holds it afterwards | Seeded violation |
| --- | --- | --- | --- | --- |
| `__tests__/api/next-config-headers.test.ts` | next.config headers: build assets under /_next/static carry the same-origin resource policy and public files do not | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-static-config.test.ts` | Stryker configuration: every module excluded as constant-only holds no function and no branch | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/policy-test-ledger.test.ts` | this ledger: its rows, outcome counts and printed number match its own command | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ard-manifest.test.ts` | ARD manifest at /.well-known/ard.json: exists as a static file Next serves from public/ | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/audit-ignore-scope.test.ts` | audit gate ignores nothing: has no ignored advisories, so every finding reds pnpm audit | keep | this test, run by `test:coverage` | not needed |
| `__tests__/branch-coverage-gaps.test.tsx` | LivePerfSection: PerfBody with real scores (non-fallback branches): renders score values (not dashes) when getScores returns real data | keep | this test, run by `test:coverage` | not needed |
| `__tests__/brand-assets.test.ts` | brand icon assets: each is each px square | keep | this test, run by `test:coverage` | not needed |
| `app/_composition/browser-rum.test.ts` | browser RUM (Vercel Analytics + Speed Insights): declares @vercel/analytics and @vercel/speed-insights as runtime deps | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/built-css-media-floor.test.ts` | the compiled stylesheet and the browserslist floor: emits no media condition with a not inside parentheses, which Safari before 16.4 drops | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ai-eval-ci-gate.test.ts` | ci.yml holds no ai-eval logic: the AI Eval required check stands on its own: has no ai-eval job and ci-gate does not wait for one | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ai-eval-workflow.test.ts` | ai-eval.yml is one always-reporting check: fires on every pull request event that changes the head, the label or the base, and on nothing else | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/biome-rules.test.ts` | biome.json lint rules: each fails the build on a minimal violation | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/build-cache-key.test.ts` | The CI build cache key covers every folder the site imports and keeps no fetched response | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/change-selectors.test.ts` | pull request selectors over a synthetic merge base: reads the canary target, its test and the vitest global setup from the repository | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-gate-job.test.ts` | ci.yml ci-gate fan-in invariants: defines a ci-gate job | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-gate-policy.test.ts` | the workflow expression model used by these cases: evaluates the comparison, boolean and context forms the ci.yml conditions use | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-job-timeouts.test.ts` | ci.yml job timeouts: each declares a positive timeout-minutes | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-playwright-apt-cache.test.ts` | ci.yml keeps a throttled apt mirror out of the Playwright install: finds every job that installs browsers | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-playwright-apt-restore.test.ts` | ci.yml restores the apt cache across runner images: finds every job that installs browsers | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-privilege-split.test.ts` | ci.yml keeps privileged token scopes away from jobs that run pull request code: gives no job that runs a repository command an OIDC, attestation or pull-request write scope | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-run-graph.test.ts` | the CI run graph: cancels a superseded pull request run and no other run | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ci-ui-filter.test.ts` | detect-changes-paths manifest: `ui` filter (visual / Argos gate): excludes package.json so a script-only edit does not trip the visual suite | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-review-predicate.test.ts` | claude-review concurrency group mirrors the review job condition: the group admits exactly what the review job admits, and routes the rest away | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-review-prompt-shapes.test.ts` | the claude-review prompt instructs shapes the verdict check can read: every verdict word the prompt instructs reads as a verdict | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-review-verdict-guard.test.ts` | the guard fetches, filters and tests the latest review comment of this run: no gh api fetch in this workflow passes a filter flag alongside --slurp | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-workflow-hardening.test.ts` | claude.yml concurrency group mirrors the job condition: admits exactly what the job admits and routes the rest to a per-run group | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-workflow-tools.test.ts` | claude.yml tool restriction: allows read-only tools and none that write | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/codeowners-coverage.test.ts` | CODEOWNERS covers the files that decide what merges and what ships: each has an owner | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/composite-setup-action.test.ts` | the shared install setup composite action: exists as a composite action | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/dependabot-config.test.ts` | dependabot.yml and the install-time release-age window: each waits at least as long as pnpm minimumReleaseAge before opening a version update | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/dependabot-peer-groups.test.ts` | dependabot.yml groups packages that are locked to one version together: finds the npm ecosystem (anti-vacuous) | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/e2e-matrix-coverage.test.ts` | ci.yml e2e-functional matrix: runs every Playwright project except the declared ungated ones | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/e2e-spec-inventory.test.ts` | e2e spec inventory: lists every spec under tests/e2e at any depth, never fewer than the floor | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/high-risk-label-base-checkout.test.ts` | high-risk-label workflow runs trusted code with its token: checks out the base commit, so a pull request cannot rewrite the script that holds the token | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/high-risk-label-workflow.test.ts` | high-risk-label workflow: runs only on pull_request opened, synchronize and reopened | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lhci-ci-job.test.ts` | ci.yml each job: LHCI GitHub status: defines the job | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lhci-status-context.test.ts` | the performance legs map to the commands and suffixes this test drives: each runs each under the suffix each | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lighthouse-collection.test.ts` | the each Lighthouse collection: collects every URL the same number of times, with no URL listed twice | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lockfile-resolution-probe-workflow.test.ts` | lockfile-resolution-probe workflow: runs weekly and on demand only | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lockfile-trust-step.test.ts` | The lockfile publish-trust step of the unit job: full history, the base it compares with and when it runs | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/measured-refresh-workflow.test.ts` | measured-refresh.yml: trigger and token: runs only on dispatch, with a psi, ask, all choice that defaults to psi | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-dispatch-scope.test.ts` | mutation job selection: runs only the changed-files job on a manual changed dispatch | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-incremental-config.test.ts` | stryker incremental config: enables incremental mode | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-weekly-shards.test.ts` | weekly mutation shards: runs every shard index from 0 to the declared count minus one | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/performance-legs.test.ts` | the performance job is two legs and an aggregator: has one job per leg and keeps the performance identifier as the aggregator | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/semgrep-ci-current-report.test.ts` | ci.yml semgrep uploads only the report of this run: skips the semgrep upload when the baseline step never ran | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/semgrep-ci-job.test.ts` | ci.yml semgrep job invariants: defines a semgrep job | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/smoke-indexnow-workflow.test.ts` | smoke.yml IndexNow job: exists beside the smoke job and keeps the deployment_status trigger | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/smoke-not-found-step.test.ts` | smoke.yml not-found step: finds the step | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/unit-shards.test.ts` | the unit suite runs as shards that a merge job joins: splits the suite across at least two runners and lets a failing leg report beside the others | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/visual-baseline-artifact.test.ts` | ci.yml regenerated visual baselines artifact: uploads only the running project linux baselines, so artifacts never carry stale copies of another project | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-action-sha-sync.test.ts` | action SHAs embedded in workflow text: each embeds only SHAs that its uses: lines pin | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-permissions.test.ts` | workflow token permissions: each never leaves a job on the repository default token (default is write) | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-review-ci.test.ts` | CI reviewer runs on trusted instructions and no repository skill: grants the reviewer exactly the read-only tool set | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/client-closure-no-zod.test.ts` | client closure scanner: names the full chain from a client file to zod through relative and alias imports | keep | this test, run by `test:coverage` | not needed |
| `__tests__/company-links.test.ts` | every machine-readable surface links employers to their company site: keeps profile.currentEmployer on the first career entry, name and URL | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/compiled-is-pseudo-element.test.ts` | compiled stylesheet: never puts a pseudo-element inside :is() or :where() in each | keep | this test, run by `test:coverage` | not needed |
| `__tests__/content-single-source.test.ts` | derived strings render exactly what they rendered before: keeps the hiring profile years, stack and receipts | keep | this test, run by `test:coverage` | not needed |
| `app/_composition/content-visibility.test.ts` | content-visibility deferral: Module renders data-cv-defer attribute only when defer is set | keep | this test, run by `test:coverage` | not needed |
| `scripts/gates/contrast-check-var.test.ts` | contrast-check theme parsing: resolves a color alias that points at another color token | keep | this test, run by `test:coverage` | not needed |
| `scripts/gates/contrast-sage-border.test.ts` | sage-300 border on surface-raised (WCAG 1.4.11): passes on the shipped theme and reports the pair at 3:1 | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/copy-controls-base.test.tsx` | copy controls markup: renders the docs copy button as a quiet .btn | keep | this test, run by `test:coverage` | not needed |
| `features/motion/ui/CRTOverlay/crt-governor-css.test.ts` | CRT frame governor in crt.css: pauses exactly the layers the stepper drives, on every level above full rate | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/css-breakpoints.test.ts` | media query breakpoints: closes every max-width query just below the next min-width step, so no width matches both or neither | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/css-compositor-animations.test.ts` | keyframes animate only what the compositor can run: finds the keyframes it is meant to guard | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/css-layer-order.test.ts` | stylesheet layer order: declares overrides as the last of the five layers, in the order theme, base, components, utilities, overrides | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/css-paint-cost.dom.test.ts` | shell command hint: does not list "ask <question>" as a command in the rendered shell | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/css-referenced-classes.test.ts` | stylesheet class selectors: matches whole class tokens, so a longer name never vouches for a shorter one | keep | this test, run by `test:coverage` | not needed |
| `scripts/gates/css-token-boundary.test.ts` | Two cases: z-index stays on the scale and focus rings use the shared token. The allowlist, CRT color and theme scale cases stay. | remove (case) | `lint:css-tokens` | add `z-index: 7` and a hand written `:focus-visible` outline to app/css/base.css; `pnpm lint:css-tokens` fails |
| `design-system/design-system-content-agnostic.test.ts` | The design system imports nothing from content. | move to a tool | `check` (add `../content/**` to the design-system restricted imports; today `@/**` and `../../**` are restricted, one level up is not) | after the move, import `'../content/hero'` in design-system/index.ts; `pnpm check` fails |
| `__tests__/meta/design-system-doc-counts.test.ts` | design-system docs state the component counts the directory holds: README table | keep | this test, run by `test:coverage` | not needed |
| `app/(en)/design-system/design-system-prop-tables.test.ts` | design-system prop tables: reads the declared keys of a props type with the compiler API | keep | this test, run by `test:coverage` | not needed |
| `app/(en)/design-system/design-system-route-coverage.test.ts` | design-system routes reach every route list: lists every design-system page on disk in the sidebar | keep | this test, run by `test:coverage` | not needed |
| `design-system/ds-dead-css.test.ts` | design-system stylesheet declares nothing a component utility overrides: leaves display, border, color, padding, font and radius of KbdKey to its utilities | keep | this test, run by `test:coverage` | not needed |
| `app/(en)/design-system/_components/ds-labelled-table-css.test.ts` | the labelled table on a phone: lets the label column grow to its longest word instead of breaking it | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/e2e-route-fetch-teardown.test.ts` | the scan reaches every e2e spec, at any depth | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/forced-colors-primary-btn.test.ts` | forced colors primary buttons: draws the double state border once, on the primary variant | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/gitleaks-install.test.ts` | gitleaks install survives a release-host outage: caches the release files under a key that changes with the version and platform | keep | this test, run by `test:coverage` | not needed |
| `__tests__/hire-action-labels.test.tsx` | the LinkedIn hire action reads the same on every surface: gives the hero action the primary label and the shared accessible name | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/home-css-entry.test.ts` | home stylesheet entry: ends app/globals.css with forced-colors.css, so the forced-colors overrides come after every other partial | keep | this test, run by `test:coverage` | not needed |
| `__tests__/identity-consistency.test.ts` | identity is consistent across every gated surface: points every LinkedIn link at the canonical social.linkedin | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/leading-ratio-utility.test.ts` | leading-ratio utilities: compiles leading-ratio-each to its ratio, the ratio as line-height and a rounded line-height | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/lighthouse-budgets.test.ts` | each Lighthouse budget: keeps each an error at or above each | keep | this test, run by `test:coverage` | not needed |
| `scripts/gates/lint-css-tokens.test.ts` | findRawHex: flags a 3-digit hex literal with its line number | keep | this test, run by `test:coverage` | not needed |
| `app/api/mcp/mcp-route-location.test.ts` | MCP route location: serves MCP from the fixed /api/mcp route and has no catch-all dynamic segment under /api | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ai-config.test.ts` | AI configuration guard: names no harness, provider-routing or local-machine term in any tracked file | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/argos-capture.test.ts` | the capture that goes to Argos: passes the page, the name and the element through | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/capture-publication-branch.test.ts` | the capture checkout switches branches during qualification: each: publishes the qualified capture only from the original feature branch | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ci-browser-install.test.ts` | ci.yml keeps the browser cache small and per browser: finds every job that installs browsers | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/component-baseline-regeneration.test.ts` | design-system baseline regeneration: requires the tracked Linux twin on every ordinary hosted run | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/coverage-parseable.test.ts` | coverage never selects a compiled document page: leaves MDX and Markdown pages out, which the coverage parser rejects as JavaScript | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/css-inventory.test.ts` | stylesheet inventory: lists every stylesheet the two entries ship, none fewer | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/css-readers-use-lister.test.ts` | stylesheet and spec readers list through the import graph and recursion: each asks the shared lister | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/css-tokens.test.ts` | meta: every custom property the stylesheet reads is defined: resolves every var() to a token the stylesheet defines | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/dead-exports.test.ts` | exports of the shared vocabulary modules have a production reader: each: every runtime export is read by production code | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/design-system-mechanism.test.ts` | design-system styling mechanism and consumers: finds every component with its source | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/docs-model-id.test.ts` | docs name the ask model from features/ask/server/model.ts: flags an id or display name that differs from ASK_MODEL | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/docs-name-real-tokens.test.ts` | the design tokens the docs name are the ones the code declares: the declaration sweep actually found tokens | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/docs-numbers.test.ts` | meta: the README states the numbers the code holds: states the years of experience the site itself states | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/dom-ts-tests.test.ts` | a .ts test that needs jsdom is named *.dom.test.ts: keeps every *.dom.test.ts out of the policy folders, which run in node | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/drag-slider-single-source.test.ts` | pointer-drag slider state machine: lives only in useDragSlider, not copied into each island | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/e2e-menu-click-hydrated.test.ts` | meta: the section menu controls are clicked only after they hydrate: sees a click on the trigger named by its accessible name | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/e2e-navigation-guard.test.ts` | Specs import test from the guard module, not from Playwright. | move to a tool | `check` (restricted imports) | after the move, import `test` from `@playwright/test` in a spec; `pnpm check` fails |
| `__tests__/meta/e2e-origin.test.ts` | Browser specs never name the default origin. | move to a tool | `check` (GritQL rule) | after the move, write the localhost origin in a spec; `pnpm check` fails |
| `__tests__/meta/e2e-viewport-widths.test.ts` | Browser specs take viewport widths from named constants. | move to a tool | `check` (GritQL rule) | after the move, set a numeric viewport width in a spec; `pnpm check` fails |
| `__tests__/meta/e2e-waits.test.ts` | browser test waits: fixed waits and frame waits appear in browser specs only in the exact listed files | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ensure-static-routes.test.ts` | Named routes require a complete static render. | rewrite to an effect | `build` output (not yet asserted) | build the app with a dynamic API read in app/(en)/cv/page.tsx and assert the route table or the build failure; `pnpm build` shows the route as dynamic |
| `__tests__/meta/env-unset-in-tests.test.ts` | Tests unset an environment variable with delete. | move to a tool | `check` (GritQL rule) | after the move, assign `process.env.X = undefined` in a test; `pnpm check` fails |
| `__tests__/meta/event-names.test.ts` | window event names have one definition: exports a constant for every event the app dispatches or listens for | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/git-history-max-buffer.test.ts` | whole-history git reads: set maxBuffer, because rev-list --all outgrows the 1 MiB spawnSync default | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/gitignore-env-files.test.ts` | meta: the .gitignore ignores every env and credential path: each is ignored | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/gitignore-worktree-symlinks.test.ts` | meta: .gitignore covers the paths the agent-worktree harness symlinks: each is ignored when materialised as a symlink | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/glyph-coverage.test.ts` | the checks that read the faces and the stylesheets: reports a glyph the faces lack and accepts the ones they hold | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/layer-direction.test.ts` | import direction rules in biome.json: accepts design-system importing the string-only class joiner | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/leading-integrity.test.ts` | meta: the line box is rounded, and nothing bypasses it: uses no Tailwind leading utility, which would set line-height directly | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/no-inline-aria-copy.test.ts` | accessible names carry no inlined copy: takes every aria-label, aria-valuetext, alt and title word from content, not from the component | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/no-real-waits.test.ts` | unit wait policy: holds real sleeps and extended timeouts at zero through the blocking ratchet gate | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/owned-module-mocks.test.ts` | unit tests exercise owned logic: requires the real each even with a shared factory | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pnpm-overrides-live.test.ts` | pnpm.overrides: flags an override whose package is absent and one whose range nothing resolves to | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pre-commit-hook.test.ts` | .husky/pre-commit: lints staged files and scans staged secrets | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pre-push-hook.test.ts` | .husky/pre-push: hands every pushed ref line to the selector | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/require-assertions.test.ts` | fixture: asserts directly | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/route-method-policy.test.ts` | route method policy: every route under app exports exactly the methods the policy names | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/snapshot-orphans.test.ts` | orphanBaselines: keeps a baseline whose spec runs on the project it names | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/source-root-coverage.test.ts` | every folder that holds tracked source is scanned by Semgrep, coverage, the source-text gate, Stryker, the strict lint overrides and the high-risk label | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/subprocess-test-timeout.child-timeout.test.ts` | a vitest timeout, not a child timeout, bounds a test that spawns or scans: flags a spawning test whose only timeout is the child option | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/subprocess-test-timeout.test.ts` | tests that start a node or tsx process: declare a timeout, because a cold tsx start under a loaded machine passes the 5 s default | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/test-placement.test.ts` | misplacedTests: reports each rule violation and no clean path | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/time-constants.test.ts` | Time unit constants live in lib/time/time.ts only. | move to a tool | `check` (GritQL rule) | after the move, declare a milliseconds per second constant in a component; `pnpm check` fails |
| `__tests__/meta/unit-query-folders.test.ts` | keeps query limits independent across folders | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/unit-suite-duration.test.ts` | the unit suite stays inside its CI budget: imports slowly | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/validate-content-coverage.test.ts` | validate-content covers every content module: includes the _-prefixed build-time aggregator | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/vitest-projects.test.ts` | parseVitestListing: groups the listed files by project | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/zod-string-formats.test.ts` | Zod 4 top-level string formats keep the acceptance of the deprecated chains: z.url() accepts and rejects exactly what z.string().url() did | keep | this test, run by `test:coverage` | not needed |
| `__tests__/metric-consistency.test.ts` | performance metrics agree with the authoritative receipts: every swept surface has content, so none can degrade to a silent no-op | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/motion-selector-spelling.test.ts` | motion selector spelling: spells every MOTION switch selector through a variant | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/motion-single-switch.test.ts` | the MOTION switch is the only motion control: finds the stylesheets and sources it guards | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/motion-variant.test.ts` | motion variants: resolves motion-off under the MOTION switch selector | keep | this test, run by `test:coverage` | not needed |
| `features/chrome/nav-chrome-offsets.test.ts` | drawer scroll lock: reserves the scrollbar gutter on the page root in every scroll state | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/no-js-controls-css.test.ts` | controls that need JavaScript: are hidden by one rule over every button that is not a form submit | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/playwright-nested-worktrees.test.ts` | playwright.config.ts and worktrees nested inside the checkout: no project collects a spec from a nested worktree (CI=each), so a second @playwright/test copy is never loaded | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/playwright-visual-projects.test.ts` | visual regression project set: each runs the visual spec that CI compares | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pnpm-supply-chain.test.ts` | pnpm supply-chain settings: refuses to resolve a version that lost its publish trust evidence | keep | this test, run by `test:coverage` | not needed |
| `features/reading/reading-views.test.tsx` | toSentence: capitalises a fragment and closes it with a period | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/release-age-exclusions.test.ts` | exclusionProblems: flags an exclusion with no dated DECISIONS entry | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/release-age-quarantine.test.ts` | npm release quarantine: pnpm refuses versions younger than seven days at install time | keep | this test, run by `test:coverage` | not needed |
| `__tests__/removed-claims.test.ts` | retired claims stay off every published surface: publishes no each | keep | this test, run by `test:coverage` | not needed |
| `__tests__/retired-claims.test.ts` | retired claims stay out of every published surface: no project, SEO keyword, eval answer or llms.txt line claims Clean Architecture | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/role-tokens.test.ts` | role tokens in the compiled stylesheet: --color-each aliases a declared primitive | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/rollback-rehearsal-workflow.test.ts` | rollback-rehearsal workflow: runs on a schedule and by hand only, never on a push or a pull request | keep | this test, run by `test:coverage` | not needed |
| `__tests__/seo-jsonld.test.ts` | ProfilePage JSON-LD per locale: points the pt page at /pt/cv in Portuguese, and the en page at /cv in English | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/route-css-entries.test.ts` | route stylesheet entries: each page group imports its own entry, and no route-only sheet is in `app/globals.css` | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/separator-token.test.ts` | the fact separator glyph: is drawn from one token that matches the glyph the content joins facts with | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/signal-color-sentences.test.tsx` | sentence text never uses the signal colour: colours every class that carries a sentence with the body token, not --color-accent | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/skip-link-styles.test.ts` | each styles: is clipped away until it takes focus | keep | this test, run by `test:coverage` | not needed |
| `__tests__/api/speculation-rules.test.ts` | speculation rules: points every page route at the rules file | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/stryker-directory-symlinks.test.ts` | stryker sandbox copy: ignores every tracked symlink that points at a directory, since the sandbox copies each file and a directory target fails with EISDIR before any mutant runs | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/tailwind-default-reset.test.ts` | Tailwind default palette, radius and shadow scales: each compiles to nothing | keep | this test, run by `test:coverage` | not needed |
| `features/motion/type-reveal-hydration.test.ts` | type reveal elements tolerate the pre-hydration mutation: every data-type-reveal element opts out of the attribute hydration check | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/viewport-tokens.test.ts` | the viewport scale in theme.css: declares every step in rem, so the breakpoints follow the root font size | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-downloads.test.ts` | workflow downloads survive a transient release-host error: each:each retries the download | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/zod-pin-wording.test.ts` | One case: zod is a tilde range in package.json. The case on agent doc wording stays. | remove (case) | `check:dep-pinning` | change the zod range in package.json to a caret; `pnpm check:dep-pinning` fails |
| `scripts/__tests__/ai-eval-hash-test-files.test.ts` | the eval hash ignores test files, which cannot change model output: keeps the hash when only each changes | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-eval-hash.test.ts` | the eval hash inputs on the real repository: are the detect-changes ai path set, not a second list | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-paths-closure.test.ts` | AI_PATHS covers the ask import closure: arms the ai jobs for every module /api/ask and its prompt import | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-paths-eval-closure.test.ts` | AI_PATHS covers the import closure of the ask route and the eval runner: walks both roots and finds the modules they import | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-paths-llm-coverage.test.ts` | AI_PATHS covers everything the LLM path exercises: exists, so the list above cannot go stale unnoticed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/bare-node-scripts.test.ts` | scripts a workflow runs with bare node: includes the high-risk label, change detection, tool pins and hook installer scripts | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/biome-fireevent-rule.test.ts` | unit interaction imports: restricts direct event dispatch from each in each tests | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/build-manifest-step.test.ts` | ci.yml build provenance manifest step: writes the manifest when RUNNER_TEMP is unset, as a local run does | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/changelog-merge.test.ts` | parseChangelogGroups: extracts date groups with their entries from an existing changelog | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-doc-drift.test.ts` | One case: the live ARCHITECTURE.md names only existing paths. The fixture cases stay. | remove (case) | `check:doc-drift` | name `lib/nope.ts` inside the checked region of ARCHITECTURE.md; `pnpm check:doc-drift` fails |
| `scripts/__tests__/check-gitleaks-fixture.test.ts` | interpretGitleaksRun (the gate cannot read clean unless gitleaks really scanned): a scanner that found the planted secret is the only accepted outcome | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-mutation-changed.test.ts` | inMutateSet glob matching: lets ** cross directories and * stay inside one | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-mutation-dry-run.test.ts` | dryRunVerdict: names every failing test and its message, and fails the check | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-mutation-kills.test.ts` | assessReport: passes when at least one covered mutant was killed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-staged.test.ts` | check:staged (the pre-commit lint reads only what the commit carries): passes when only an unstaged file in the tree is unformatted | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-cli.test.ts` | ci:full command line: is what the package script runs | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-linux-cli.test.ts` | ci:full --linux command line: lists no linux stage by default and declares one not-run entry that names the flag | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-linux.test.ts` | docker argv: pulls the image tagged with the Playwright version the lockfile resolves | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-performance-legs.test.ts` | the local mirror of the performance legs: names the leg that runs the command of stage each | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-review-fixes.test.ts` | gitleaks scans what the CI job scans: reads the scan flags out of ci.yml | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-run.test.ts` | runStages order and failure: runs one stage at a time, never overlapping the next | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-stages.test.ts` | stage order: has unique ids and starts with the cheapest whole-repository check | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-workflow-env.test.ts` | workflowEnvFor: merges the workflow env with the env of the mirrored jobs, the job winning | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-verify-parity.test.ts` | quality-fast steps are reproduced by the local verify chain: finds the quality-fast steps | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-workflow.test.ts` | parseWorkflow on the real ci.yml: reads jobs, needs, matrix projects, job outputs and step ids | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/decisions-archive.test.ts` | anchors: puts one anchor line before each dated bullet and keeps the bullet bytes | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/decisions-index.test.ts` | One case: the committed DECISIONS.md is the generated index. The size, bullet count and parser cases stay. | remove (case) | `check:decisions-index` | edit one line of DECISIONS.md by hand; `pnpm check:decisions-index` fails |
| `scripts/__tests__/feature-map.test.ts` | renderFeatureMap: lists each feature with its path prefixes and no file counts, so adding a file needs no regeneration | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/gate-manifest.test.ts` | the gate manifest: names every gate once | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/generate-discovery-files.test.ts` | discovery files generator: renders llms.txt byte-identical to the committed file | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/generate-sitemap-lastmod.test.ts` | sitemap lastmod ledger: matches the files each route renders, so no content changed without a new date | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/high-risk-paths.test.ts` | isHighRisk: does not flag each | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/import-closure.test.ts` | importClosure: returns the roots and every module they reach, sorted and without duplicates | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/indexnow-ping.test.ts` | protocol constants: uses the shared IndexNow endpoint and the production host only | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/install-playwright-browsers.test.ts` | configureApt: makes apt wait for a held dpkg lock and retry a stalled download on a Linux CI runner | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/lighthouse-part.test.ts` | the Lighthouse parts of each: declares each part once | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/lint-css-tokens-class-collision.test.ts` | No component class collides with a theme utility. | keep | itself | a planted `.text-accent` rule did not fail `pnpm lint:css-tokens` |
| `scripts/__tests__/lint-css-tokens-legacy-var.test.ts` | No shipped source writes a lone variable in brackets. | keep | itself and `lint:css-tokens` | the seven old uses failed both the test and the command |
| `scripts/__tests__/lint-css-tokens-px.test.ts` | the repository against the px size rule: keeps the allowlist empty | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/main-module-guard.test.ts` | script entry guards: resolve symlinks before comparing argv[1] with import.meta.url | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/mutation-shard.test.ts` | assignShards: puts every file in exactly one shard | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/next-polyfill-patch.test.ts` | the pnpm patch that empties the Next.js polyfill bundles: is registered for the installed Next.js version | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/no-orphan-script-lib.test.ts` | scripts/lib has no orphan module: flags a module nothing references | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/primitive-css-colocation.test.ts` | each stylesheet colocation: holds the base rules in its own stylesheet | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/push-selection.test.ts` | classifyChange: sends a source path through the module graph | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/regenerate.test.ts` | pnpm regenerate: names only scripts that exist, and every text generator in package.json | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/run-semgrep.test.ts` | run-semgrep wrapper: exits 2 with a clear message when semgrep is not installed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/semgrep-baseline.test.ts` | the fingerprint: ignores whitespace and a leading ./ and keeps rule, path and code apart | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/semgrep-fixtures.test.ts` | The semgrep fixtures hold their sinks, the vendored rules exist and the real scan ignores the fixtures. | remove | `semgrep-selftest`; `semgrep-baseline` for the ignore line | empty the rules list in .semgrep/secrets.yml; `node scripts/gates/check-semgrep-fixture.ts` fails. For the ignore line, drop it and run the semgrep scan then `node scripts/gates/check-semgrep-baseline.ts --sarif semgrep.sarif` |
| `scripts/__tests__/semgrep-fp-baseline.test.ts` | semgrep false-positive baseline: declares a probe for every file in the probe set | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/verify-runner.test.ts` | the verify step list: runs the same gates as the chain it replaced, plus the DECISIONS index gate | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/visual-links-feed-precondition.test.ts` | the links-en baseline depends on the links feed fixture: names the same fixture in the helper, ci.yml and ci:full, and the file exists | keep | this test, run by `test:coverage` | not needed |
