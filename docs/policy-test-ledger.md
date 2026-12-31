# Test ledgers

Three ledgers for a person who changes tests: files that read the repository, browser tests that a unit test also states, and `@cross-browser` tags.

## Policy test ledger

Unit test files that read the repository instead of only running product code.
Scope: `__tests__/meta`, `__tests__/ci`, `__tests__/api`, `__tests__/css`, `scripts/__tests__`, the root of `__tests__` and the files the command names one by one, which moved from that root to sit beside their subject.
Every outcome that is not keep is a proposal.

### How the files are found

Run from the repository root. It prints 273, which is the number of rows below.

```sh
git grep -lE "readFile|readdir|globSync|ls-files|existsSync|listTrackedFiles|trackedFiles|process\.cwd\(\)|import\.meta\.(dirname|url)|__dirname|helpers/(components-css|css-rules|stylesheets|production-sources|e2e-spec-sources|modules|tailwind)|scripts/lib/(css-files|e2e-specs|git)|gates/manifest|lighthouserc|from .(\.\./)+[^ ]*\.(json|ya?ml)" -- '__tests__/meta/*.test.*' '__tests__/ci/*.test.*' 'scripts/__tests__/*.test.*' ':(glob)__tests__/*.test.*' '__tests__/api/*.test.*' ':(exclude)__tests__/api/error-day-index.test.ts' '__tests__/css/*.test.*' 'app/(en)/design-system/_components/ds-labelled-table-css.test.ts' 'app/(en)/design-system/design-system-prop-tables.test.ts' 'app/(en)/design-system/design-system-route-coverage.test.ts' 'app/_composition/browser-rum.test.ts' 'app/_composition/content-visibility.test.ts' 'app/api/mcp/mcp-route-location.test.ts' 'design-system/design-system-content-agnostic.test.ts' 'design-system/ds-dead-css.test.ts' 'features/chrome/nav-chrome-offsets.test.ts' 'features/motion/type-reveal-hydration.test.ts' 'features/motion/ui/CRTOverlay/crt-governor-css.test.ts' 'features/reading/reading-views.test.tsx' 'scripts/gates/contrast-check-var.test.ts' 'scripts/gates/contrast-sage-border.test.ts' 'scripts/gates/css-token-boundary.test.ts' 'scripts/gates/lint-css-tokens.test.ts' \
  | grep -vxF -f <(sed -n '/^<!-- excluded -->$/,/^<!-- end -->$/p' docs/policy-test-ledger.md | grep test) \
  | wc -l
```

The pattern is a text match, so it can miss a file that reads the repository through a helper it does not name.
The files below match it but read only their own fixtures or temporary directories, so they have no row.
This was judged from their read calls and titles, not from a full read.

<!-- excluded -->
scripts/__tests__/compare-mutants-stryker.test.ts
scripts/__tests__/baseline-docs.test.ts
scripts/__tests__/blind-fixtures.test.ts
scripts/__tests__/check-doc-drift.paths.test.ts
scripts/__tests__/check-mutation-changed-stryker-output.test.ts
scripts/__tests__/mutation-changed-local-load-time.test.ts
scripts/__tests__/mutation-changed-part.test.ts
scripts/__tests__/mutation-changed-stryker-lines.test.ts
scripts/__tests__/mutation-changed-verdict.test.ts
__tests__/api/api-failure-envelope.test.ts
__tests__/meta/run-tmpdir.test.ts
__tests__/api/persisted-records-no-iphash.test.ts
scripts/__tests__/baseline-artifact.test.ts
scripts/__tests__/check-bundle-size.test.ts
scripts/__tests__/check-dead-code.test.ts
scripts/__tests__/check-dep-pinning.test.ts
scripts/__tests__/check-dependency-vetting.test.ts
scripts/__tests__/check-detect-changes-paths.test.ts
scripts/__tests__/check-detect-changes-paths-unknown.test.ts
scripts/__tests__/check-doc-scripts.agent-files.test.ts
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
scripts/__tests__/check-no-dashes-conflict.test.ts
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
scripts/__tests__/detect-changes-unknown.test.ts
scripts/__tests__/flight-payload.test.ts
scripts/__tests__/gate-negative-controls.test.ts
scripts/__tests__/git-lib.test.ts
scripts/__tests__/is-main.test.ts
scripts/__tests__/seeded-faults-stop.test.ts
scripts/__tests__/seeded-faults-vitest-loop.test.ts
scripts/__tests__/seeded-faults-vitest.test.ts
scripts/__tests__/seeded-faults.test.ts
scripts/__tests__/compare-mutants.test.ts
scripts/__tests__/semgrep-lib.test.ts
scripts/__tests__/server-trace.test.ts
scripts/__tests__/sitemap-lastmod.test.ts
scripts/__tests__/verify-static-first.test.ts
<!-- end -->

### Outcomes

| Outcome | Files |
| --- | --- |
| keep | 261 |
| move to a tool | 6 |
| rewrite to an effect | 1 |
| remove | 1 |
| remove (case) | 4 |
| total | 273 |

`remove (case)` means that only the named cases repeat a gate and the rest of the file stays.
When unsure, the outcome is keep.
Keep rows were classified from titles and read calls, and their property text is the first describe and case title of the file, or a summary of its cases.
No seeded violation was run: each one below is the command that should show it.
A case in a file that the gate manifest names as a fixture can go only if the rest of the file still proves that gate.

### Removed and moved tests

Commit `ce37cc7d` removed three test files and moved two.

| Earlier file | What holds its behaviour now |
| --- | --- |
| `__tests__/meta/budget-mock-factory.test.ts` | `__tests__/meta/owned-module-mocks.test.ts`, "keeps the unit suite on real modules". It refuses any mock of `features/ask/server/budget`, so a new export reaches every test. |
| `__tests__/meta/rate-limit-mock-helper.test.ts` | the same case, which refuses any mock of `lib/rate-limit/rate-limit`. |
| `__tests__/meta/home-ask-metrics-empty-cache.test.ts` | `app/_composition/AiMetricsSection/AiMetricsSection.empty-cache.test.ts`, the same two cases over the real metrics read and a fake Redis. |
| `__tests__/meta/home-measured-cache.test.ts` | moved to `features/measured/ui/home-measured-cache.test.ts`. |
| `scripts/__tests__/ask-eval-report.test.ts` | moved to `evals/ask/report.test.ts`. |
| `scripts/__tests__/lhci-seed.test.ts` | a saved report over budget: each lhci gate command exits 1 on each budget it breaks | keep | this test, run by `test:coverage` | not needed |

### Ledger

| File | Property held | Outcome | Holds it afterwards | Seeded violation |
| --- | --- | --- | --- | --- |
| `__tests__/meta/node-version.test.ts` | one Node major: `engines`, `.nvmrc` and `@types/node` agree | keep | this test, run by `test:coverage` | not needed |
| `__tests__/api/next-config-headers.test.ts` | next.config headers: build assets under /_next/static carry the same-origin resource policy and public files do not | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-static-config.test.ts` | Stryker configuration: every module excluded as constant-only holds no function and no branch | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/e2e-stability.test.ts` | browser tests never repeat until they pass, and each frame wait carries its own deadline | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/policy-test-ledger.test.ts` | this ledger: its rows, outcome counts and printed number match its own command | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/bump-tool.test.ts` | bump command: moves every copy of a pinned tool in a copy of the real files, and writes nothing when it refuses | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/checkout-credentials.test.ts` | workflow checkouts: none keeps the job token in the git config | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/checkout-history.test.ts` | workflow checkouts: only the secret scan downloads old file contents with the whole history | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/checkout-stall.test.ts` | workflows with a required check: git abandons a stalled fetch, so checkout can try again inside the job timeout | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/generate-github-city.test.ts` | the committed city file holds no title the publication rules refuse | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/generated-files-check.test.ts` | discovery files and sitemap dates: a stale committed file fails its check before the unit suite | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ard-manifest.test.ts` | ARD manifest at /.well-known/ard.json: exists as a static file Next serves from public/ | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/audit-ignore-scope.test.ts` | audit gate ignores nothing: has no ignored advisories, so every finding reds pnpm audit | keep | this test, run by `test:coverage` | not needed |
| `__tests__/branch-coverage-gaps.test.tsx` | LivePerfSection: PerfBody with real scores (non-fallback branches): renders score values (not dashes) when getScores returns real data | keep | this test, run by `test:coverage` | not needed |
| `__tests__/brand-assets.test.ts` | brand icon assets: each is each px square | keep | this test, run by `test:coverage` | not needed |
| `app/_composition/browser-rum.test.ts` | browser telemetry (Vercel Web Analytics and field vitals): declares @vercel/analytics as a runtime dep | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/bar-lengths-in-rem.test.ts` | stylesheets: a shared box length is written in rem, so it is the same size on every element in a browser without @property | keep | this test, run by `test:coverage` | the two cases in the file |
| `__tests__/css/container-fallback.test.ts` | stylesheets and browsers without container queries: a layout a container query gives also exists without one, or is listed | keep | this test, run by `test:coverage` | the two cases in the file |
| `__tests__/css/built-css-media-floor.test.ts` | the compiled stylesheet and the browserslist floor: emits no media condition with a not inside parentheses, which Safari before 16.4 drops | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ai-eval-ci-gate.test.ts` | ci.yml holds no ai-eval logic: the AI Eval required check stands on its own: has no ai-eval job and ci-gate does not wait for one | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ai-eval-prompt-baseline.test.ts` | the prompt the eval hash reads: is the system message the route sends for each language | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ai-eval-workflow.test.ts` | ai-eval.yml reports the AI Eval required check: fires on every pull request event that changes the head, the label or the base, and on nothing else | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/ask-eval-filtered-dispatch.test.ts` | ask-eval.yml: a dispatch that names ids runs only those, without the Redis credentials, in place of the full run | keep | this test, run by `test:coverage` | not needed |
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
| `__tests__/ci/dependabot-config.test.ts` | dependabot.yml and the install-time release-age window: each cooldown is at least pnpm minimumReleaseAge, and no ecosystem opens version updates | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/dependabot-peer-groups.test.ts` | dependabot.yml groups packages that are locked to one version together: finds the npm ecosystem (anti-vacuous) | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/e2e-matrix-coverage.test.ts` | ci.yml e2e-functional matrix: runs every Playwright project except the declared ungated ones | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/e2e-spec-inventory.test.ts` | e2e spec inventory: lists every spec under tests/e2e at any depth, never fewer than the floor | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/high-risk-label-base-checkout.test.ts` | high-risk-label workflow runs trusted code with its token: checks out the base commit, so a pull request cannot rewrite the script that holds the token | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/high-risk-label-workflow.test.ts` | high-risk-label workflow: runs only on pull_request opened, synchronize and reopened | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lighthouse-collection.test.ts` | the each Lighthouse collection: collects every URL the same number of times, with no URL listed twice | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lighthouse-page-coverage.test.ts` | the each Lighthouse profile and the pages of the site: measures every page file and sitemap address that is not excepted | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lockfile-resolution-probe-workflow.test.ts` | lockfile-resolution-probe workflow: runs weekly and on demand only | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/lockfile-trust-step.test.ts` | The lockfile publish-trust step of the unit job: full history, the base it compares with and when it runs | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/measured-refresh-workflow.test.ts` | measured-refresh.yml: trigger and token: runs only on dispatch, with a psi, ask, all choice that defaults to psi | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-dispatch-scope.test.ts` | mutation job selection: runs only the changed-files job on a manual changed dispatch | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-schedule-alert.test.ts` | the alert for a scheduled mutation run without a score: runs only for the schedule event, after all three jobs, even when they fail | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/mutation-weekly-shards.test.ts` | weekly mutation shards: runs every shard index from 0 to the declared count minus one | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/performance-legs.test.ts` | the performance job is two legs and an aggregator: has one job per leg and keeps the performance identifier as the aggregator | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/semgrep-ci-current-report.test.ts` | ci.yml semgrep uploads only the report of this run: skips the semgrep upload when the baseline step never ran | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/semgrep-ci-job.test.ts` | ci.yml semgrep job invariants: defines a semgrep job | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/smoke-failure-issue.test.ts` | smoke.yml issue: a failed or degraded smoke run opens one issue, updates it and closes it on the next clean run | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/smoke-indexnow-workflow.test.ts` | smoke.yml IndexNow job: exists beside the smoke job and keeps the deployment_status trigger | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/smoke-artifact-step.test.ts` | smoke.yml new deployment step: reads the health of the new deployment with a token of this run | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/smoke-not-found-step.test.ts` | smoke.yml not-found step: finds the step | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/unit-shards.test.ts` | the unit suite runs as shards that a merge job joins: splits the suite across at least two runners and lets a failing leg report beside the others | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/visual-baseline-artifact.test.ts` | ci.yml regenerated visual baselines artifact: uploads only the running project linux baselines, so artifacts never carry stale copies of another project | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-action-sha-sync.test.ts` | action SHAs embedded in workflow text: each embeds only SHAs that its uses: lines pin | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-permissions.test.ts` | workflow token permissions: each never leaves a job on the repository default token (default is write) | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-step-references.test.ts` | workflow steps: refer only to an earlier step of their job, and only named ones may fail without failing it; pull request workflows read only the listed secrets | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/claude-review-ci.test.ts` | CI reviewer runs on trusted instructions and no repository skill: grants the reviewer exactly the read-only tool set | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/client-closure-no-zod.test.ts` | client closure scanner: names the full chain from a client file to zod through relative and alias imports, and keeps the registry and navigation labels out of the first load | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/client-server-boundary.test.ts` | the client to server scanner: names the chain from a client file to a server module, direct and through a helper | keep | this test, run by `test:coverage` | not needed |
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
| `__tests__/css/forced-colors-error-lead.test.ts` | forced colors error lead action: draws the primary button border around the lead action of the error sentence | keep | this test, run by `test:coverage` | not needed |
| `scripts/gates/css-token-boundary.test.ts` | Two cases: z-index stays on the scale and focus rings use the shared token. The allowlist, CRT color and theme scale cases stay. | remove (case) | `lint:css-tokens` | add `z-index: 7` and a hand written `:focus-visible` outline to app/css/base.css; `pnpm lint:css-tokens` fails |
| `design-system/design-system-content-agnostic.test.ts` | The design system imports nothing from content. | move to a tool | `check` (add `../content/**` to the design-system restricted imports; today `@/**` and `../../**` are restricted, one level up is not) | after the move, import `'../content/hero'` in design-system/index.ts; `pnpm check` fails |
| `__tests__/meta/design-system-doc-counts.test.ts` | design-system docs state the component counts the directory holds: README table | keep | this test, run by `test:coverage` | not needed |
| `app/(en)/design-system/design-system-prop-tables.test.ts` | design-system prop tables: reads the declared keys of a props type with the compiler API | keep | this test, run by `test:coverage` | not needed |
| `app/(en)/design-system/design-system-route-coverage.test.ts` | design-system routes reach every route list: lists every design-system page on disk in the sidebar | keep | this test, run by `test:coverage` | not needed |
| `design-system/ds-dead-css.test.ts` | design-system stylesheet declares nothing a component utility overrides: leaves display, border, color, padding, font and radius of KbdKey to its utilities | keep | this test, run by `test:coverage` | not needed |
| `app/(en)/design-system/_components/ds-labelled-table-css.test.ts` | the labelled table on a phone: lets the label column grow to its longest word instead of breaking it | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/e2e-route-fetch-teardown.test.ts` | the scan reaches every e2e spec, at any depth | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/forced-colors-primary-btn.test.ts` | forced colors primary buttons: draws the double state border once, on the primary variant | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/github-city-refresh.test.ts` | the city refresh: runs once a day and by hand, can write nothing to the repository, and publishes with the built-in token and the two publish secrets in one step only | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/gitleaks-install.test.ts` | gitleaks install survives a release-host outage: caches the release files under a key that changes with the version and platform | keep | this test, run by `test:coverage` | not needed |
| `__tests__/hire-action-labels.test.tsx` | the LinkedIn hire action reads the same on every surface: gives the hero action the primary label and the shared accessible name | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/home-css-entry.test.ts` | home stylesheet entry: ends app/globals.css with forced-colors.css, so the forced-colors overrides come after every other partial | keep | this test, run by `test:coverage` | not needed |
| `__tests__/identity-consistency.test.ts` | identity is consistent across every gated surface: points every LinkedIn link at the canonical social.linkedin | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/leading-ratio-utility.test.ts` | leading-ratio utilities: compiles leading-ratio-each to its ratio, the ratio as line-height and a rounded line-height | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/lighthouse-aggregation.test.ts` | the each Lighthouse verdict: collects three runs and judges their median, with no assertion choosing another way | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/lighthouse-budgets.test.ts` | each Lighthouse budget: keeps each an error at or above each | keep | this test, run by `test:coverage` | not needed |
| `scripts/gates/lint-css-tokens.test.ts` | findRawHex: flags a 3-digit hex literal with its line number | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/lint-css-tokens-fails-on-raw-color.test.ts` | the command lint:css-tokens runs: exits 0 on a copy of this tree, and 1 once it holds a raw color | keep | this test, run by `test:coverage` | not needed |
| `app/api/mcp/mcp-route-location.test.ts` | MCP route location: serves MCP from the fixed /api/mcp route and has no catch-all dynamic segment under /api | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/agent-merge-lock.test.ts` | agent merge lock: makes Claude Code ask the owner before each merge route | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ai-config.test.ts` | AI configuration guard: names no harness, provider-routing or local-machine term in any tracked file | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/api-envelope.test.ts` | the JSON envelope of app/api: is left only by the routes listed as having their own shape, each named in STANDARDS.md | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/argos-capture.test.ts` | the capture that goes to Argos: passes the page, the name and the element through | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/capture-publication-branch.test.ts` | the capture checkout switches branches during qualification: each: publishes the qualified capture only from the original feature branch | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/ci-browser-install.test.ts` | ci.yml keeps the browser cache small and per browser: finds every job that installs browsers | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/component-baseline-regeneration.test.ts` | design-system baseline regeneration: requires the tracked Linux twin on every ordinary hosted run | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/contact-counter-runbook.test.ts` | the contact alert commands in the runbook raise the counter and clear it again | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/coverage-parseable.test.ts` | coverage never selects a compiled document page: leaves MDX and Markdown pages out, which the coverage parser rejects as JavaScript | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/css-inventory.test.ts` | stylesheet inventory: lists every stylesheet the entries ship, none fewer | keep | this test, run by `test:coverage` | not needed |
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
| `__tests__/meta/git-listing-tests.test.ts` | tests that list the files of the repository live in the folders that a mutation run leaves out | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/gitignore-env-files.test.ts` | meta: the .gitignore ignores every env and credential path: each is ignored | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/gitignore-worktree-symlinks.test.ts` | meta: .gitignore covers the paths the agent-worktree harness symlinks: each is ignored when materialised as a symlink | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/glyph-coverage.test.ts` | the checks that read the faces and the stylesheets: reports a glyph the faces lack and accepts the ones they hold | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/layer-direction.test.ts` | import direction rules in biome.json, and the one doorway into design-system for `.ts`, `.tsx` and `.mdx` files | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/leading-integrity.test.ts` | meta: the line box is rounded, and nothing bypasses it: uses no Tailwind leading utility, which would set line-height directly | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/mutation-sandbox-ignored.test.ts` | a mutation sandbox left in the tree is collected by neither suite, and a run rooted in one still finds its tests | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/no-inline-aria-copy.test.ts` | accessible names carry no inlined copy: takes every aria-label, aria-valuetext, alt and title word from content, not from the component | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/no-real-waits.test.ts` | unit wait policy: holds real sleeps and extended timeouts at zero through the blocking ratchet gate | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/owned-module-mocks.test.ts` | unit tests exercise owned logic: requires the real each even with a shared factory | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pnpm-overrides-live.test.ts` | pnpm overrides: flags an override whose package is absent and one whose range nothing resolves to | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pre-commit-hook.test.ts` | .husky/pre-commit: lints, scans and tests the staged version even when the checkout fails | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/pre-push-hook.test.ts` | .husky/pre-push: accepts a clean pushed range with a dirty checkout and skips pnpm | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/require-assertions.test.ts` | the runtime assertion requirement: is switched on for every project of the unit suite | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/route-method-policy.test.ts` | route method policy: every route under app exports exactly the methods the policy names | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/snapshot-orphans.test.ts` | orphanBaselines: keeps a baseline whose spec runs on the project it names | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/source-root-coverage.test.ts` | every folder that holds tracked source is scanned by Semgrep, coverage, the source-text gate, Stryker, the strict lint overrides and the high-risk label | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/subprocess-test-timeout.child-timeout.test.ts` | a vitest timeout, not a child timeout, bounds a test that spawns or scans: flags a spawning test whose only timeout is the child option | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/subprocess-test-timeout.test.ts` | tests that start a node or tsx process: declare a timeout, because a cold tsx start under a loaded machine passes the 5 s default | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/tailwind-sources.test.ts` | every published file is inside a source that Tailwind reads, and no class name of a test reaches the CSS | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/test-placement.test.ts` | misplacedTests: reports each rule violation and no clean path | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/time-constants.test.ts` | Time unit constants live in lib/time/time.ts only. | move to a tool | `check` (GritQL rule) | after the move, declare a milliseconds per second constant in a component; `pnpm check` fails |
| `__tests__/meta/typecheck-seed.test.ts` | the repository tsconfig: reports one violation for each of the three seeded flags | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/unit-query-folders.test.ts` | keeps query limits independent across folders | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/unit-suite-duration.test.ts` | the unit suite stays inside its CI budget: runs a test that touches no DOM in the node environment, so it pays no jsdom start | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/validate-content-coverage.test.ts` | validate-content covers every content module: includes the _-prefixed build-time aggregator | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/vitest-projects.test.ts` | parseVitestListing: groups the listed files by project | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/zod-string-formats.test.ts` | Zod 4 top-level string formats keep the acceptance of the deprecated chains: z.url() accepts and rejects exactly what z.string().url() did | keep | this test, run by `test:coverage` | not needed |
| `__tests__/metric-consistency.test.ts` | performance metrics agree with the authoritative receipts: every swept surface has content, so none can degrade to a silent no-op | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/motion-restyle-scope.test.ts` | stylesheets: no rule under the motion switch ends in a selector that matches every element of a kind, so one click restyles only what it changes | keep | this test, run by `test:coverage` | the cases in the file |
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
| `__tests__/css/typed-selector-nowrap.test.ts` | typed lines: no rule whose selector names `[data-type-reveal]` declares nowrap or pre | keep | this test, run by `test:coverage` | not needed |
| `__tests__/css/viewport-tokens.test.ts` | the viewport scale in theme.css: declares every step in rem, so the breakpoints follow the root font size | keep | this test, run by `test:coverage` | not needed |
| `__tests__/ci/workflow-downloads.test.ts` | workflow downloads survive a transient release-host error: each:each retries the download | keep | this test, run by `test:coverage` | not needed |
| `__tests__/meta/zod-pin-wording.test.ts` | One case: zod is a tilde range in package.json. The case on agent doc wording stays. | remove (case) | `check:dep-pinning` | change the zod range in package.json to a caret; `pnpm check:dep-pinning` fails |
| `scripts/__tests__/ai-eval-hash-test-files.test.ts` | the eval hash ignores test files, which cannot change model output: keeps the hash when only each changes | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-eval-hash.test.ts` | the eval hash inputs on the real repository: are the shaping modules the runner imports and the module the run substitutes | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-eval-not-hashed.test.ts` | why each module the eval hash leaves out cannot change an answer or a verdict: states a reason for every such module and for every value it exports | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-eval-pay-inputs.test.ts` | the inputs that make the eval paid again, and the classification of what the eval runner imports: a change of the prompt, the model, a limit or the verdict changes the content hash, an edit of what cannot change an answer does not | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-eval-unseen-inputs.test.ts` | the eval has no input that its import closure cannot see: reads no file at run time and computes no import | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-paths-closure.test.ts` | AI_PATHS covers the ask import closure: arms the ai jobs for every module /api/ask and its prompt import | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-paths-eval-closure.test.ts` | AI_PATHS covers the import closure of the ask route and the eval runner: walks both roots and finds the modules they import | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ai-paths-llm-coverage.test.ts` | AI_PATHS covers everything the LLM path exercises: exists, so the list above cannot go stale unnoticed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/bare-node-scripts.test.ts` | scripts a workflow runs with bare node: includes the high-risk label, change detection, tool pins and hook installer scripts | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/biome-boundaries.test.ts` | import direction in the editor and on commit: the lint plugin reports the imports the boundary report refuses | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/biome-client-router.test.ts` | the import rule refuses the client router that the browser build does not have, in one file per rule block | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/biome-fireevent-rule.test.ts` | unit interaction imports: restricts direct event dispatch from each in each tests | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/build-manifest-step.test.ts` | ci.yml build provenance manifest step: writes the manifest when RUNNER_TEMP is unset, as a local run does | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/changelog-merge.test.ts` | parseChangelogGroups: extracts date groups with their entries from an existing changelog | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-doc-drift.every-gate.test.ts` | the command checks the directory tree, script names and cited paths in an isolated Git repository | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-doc-drift.test.ts` | One case: the live ARCHITECTURE.md names only existing paths. The fixture cases stay. | remove (case) | `check:doc-drift` | name `lib/nope.ts` inside the checked region of ARCHITECTURE.md; `pnpm check:doc-drift` fails |
| `scripts/__tests__/check-gitleaks-fixture.test.ts` | interpretGitleaksRun (the gate cannot read clean unless gitleaks really scanned): a scanner that found the planted secret is the only accepted outcome | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-mutation-changed.test.ts` | inMutateSet glob matching: lets ** cross directories and * stay inside one | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-mutation-dry-run.test.ts` | dryRunVerdict: names every failing test and its message, and fails the check | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-mutation-kills.test.ts` | assessReport: passes when at least one covered mutant was killed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-process-shim.test.ts` | check-process-shim.ts (the built client chunks read only env and emit from the process shim): passes every compiled form of an allowed read | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-ratchet.scratch-folder.test.ts` | the ratchet waits for Biome and removes its temporary folder when another count fails | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/check-staged.test.ts` | check:staged (the pre-commit lint reads only what the commit carries): passes when only an unstaged file in the tree is unformatted | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-cli.test.ts` | ci:full command line: is what the package script runs | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-linux-cli.test.ts` | ci:full --linux command line: lists no linux stage by default and declares one not-run entry that names the flag | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-linux.test.ts` | docker argv: pulls the image tagged with the Playwright version the lockfile resolves | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-performance-legs.test.ts` | the local mirror of the performance legs: names the leg that runs the command of stage each | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-record.test.ts` | the ci:full run after a red one: failed stages and spec files run first, then every stage; reads STAGES | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-review-fixes.test.ts` | gitleaks scans what the CI job scans: reads the scan flags out of ci.yml | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-run.test.ts` | runStages order and failure: runs one stage at a time, never overlapping the next | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-stages.test.ts` | stage order: has unique ids and starts with the cheapest whole-repository check | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-full-workflow-env.test.ts` | workflowEnvFor: merges the workflow env with the env of the mirrored jobs, the job winning | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-verify-parity.test.ts` | quality-fast steps are reproduced by the local verify chain: finds the quality-fast steps | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/ci-workflow.test.ts` | parseWorkflow on the real ci.yml: reads jobs, needs, matrix projects, job outputs and step ids | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/decisions-archive.test.ts` | anchors: puts one anchor line before each dated bullet and keeps the bullet bytes | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/decisions-index.test.ts` | One case: the committed DECISIONS.md is the generated index. The size, bullet count and parser cases stay. | remove (case) | `check:decisions-index` | edit one line of DECISIONS.md by hand; `pnpm check:decisions-index` fails |
| `scripts/__tests__/decisions-presence.test.ts` | a record of the merge base that is gone is refused, in temporary and shallow repositories; ci.yml hands the step its base commit | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/detect-changes-settings.test.ts` | the settings reader without a YAML parser agrees with one, or throws, on the committed pnpm-workspace.yaml and on generated files | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/failure-record.test.ts` | the run after a red one: what failed runs first, only static passes on an identical tree are reused | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/failure-record-commands.test.ts` | pnpm verify and the push check: the run after a red one starts with what failed and stops while it fails | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/feature-map.test.ts` | renderFeatureMap: lists each feature with its path prefixes and no file counts, so adding a file needs no regeneration | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/gate-manifest.test.ts` | the gate manifest: names every gate once | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/audit-seed.test.ts` | the audit gate: fails on a moderate advisory the registry reports | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/contact-redis-seed.redis.test.ts` | the contact Redis gate: fails when the admission script loses its cap | keep | this test, run by `contact-redis` | not needed |
| `scripts/__tests__/generate-discovery-files.test.ts` | discovery files generator: renders llms.txt byte-identical to the committed file | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/generate-sitemap-lastmod.test.ts` | sitemap lastmod ledger: matches the files each route renders, so no content changed without a new date | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/high-risk-paths.test.ts` | isHighRisk: does not flag each | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/import-closure.test.ts` | importClosure: returns the roots and every module they reach, sorted and without duplicates | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/indexnow-ping.test.ts` | protocol constants: uses the shared IndexNow endpoint and the production host only | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/install-playwright-browsers.test.ts` | configureApt: makes apt wait for a held dpkg lock and retry a stalled download on a Linux CI runner | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/lighthouse-ci.test.ts` | lighthouse-ci: fails on the first low score, with no second measurement | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/lighthouse-part.test.ts` | the Lighthouse parts of each: declares each part once | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/menu-shots-publish.test.ts` | publishing the menu pictures: a failure at any step keeps the served set, and the release stays under its asset limit | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/menu-shots-release.test.ts` | the GitHub release of the menu pictures: a release list that lags behind the creation causes no second creation | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/lint-css-tokens-class-collision.test.ts` | No component class collides with a theme utility. | keep | itself and `lint:css-tokens` | add a `.text-accent` rule that sets a property to a sheet in app/css; `pnpm lint:css-tokens` fails |
| `scripts/__tests__/lint-css-tokens-legacy-var.test.ts` | No shipped source writes a lone variable in brackets. | keep | itself and `lint:css-tokens` | the seven old uses failed both the test and the command |
| `scripts/__tests__/lint-css-tokens-px.test.ts` | the repository against the px size rule: keeps the allowlist empty | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/main-module-guard.test.ts` | script entry guards: resolve symlinks before comparing argv[1] with import.meta.url | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/mutation-changed-load-time.test.ts` | the parts of a file built of constants that load with it: keeps the constants apart and measures them against the tests that import the file | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/mutation-changed-split.test.ts` | the cuts of a large file: lose and repeat no mutant of a large file | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/mutation-shard.test.ts` | assignShards: puts every file in exactly one shard | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/next-polyfill-patch.test.ts` | the pnpm patch that empties the Next.js polyfill bundles: is registered for the installed Next.js version | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/next-client-router.test.ts` | the replaced router modules are what the generator writes from the installed Next.js, and a module that throws has no live caller | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/next-client-router-sources.test.ts` | a replaced Next.js module whose source changed is read again before its fingerprint is updated | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/no-orphan-script-lib.test.ts` | scripts/lib has no orphan module: flags a module nothing references | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/og-image-record.test.ts` | social image record: public/og.png and the record of its inputs match what the generator would render | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/primitive-css-colocation.test.ts` | each stylesheet colocation: holds the base rules in its own stylesheet | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/push-selection.test.ts` | classifyChange: sends a source path through the module graph | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/regenerate.test.ts` | pnpm regenerate: names only scripts that exist, and every text generator in package.json | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/reuse-plan.test.ts` | the reuse plan: a browser step runs again unless an earlier run of the same pull request passed it on the same inputs | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/reuse-specs.test.ts` | the page spec selection: a spec file is left out only when an earlier full run passed it and nothing it reads changed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/reuse-specs-lister.test.ts` | the page spec listing: Playwright lists a shard from the files of the old tree, with no runner file and no token | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/run-semgrep.test.ts` | run-semgrep wrapper: exits 2 with a clear message when semgrep is not installed | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/semgrep-baseline.test.ts` | the fingerprint: ignores whitespace and a leading ./ and keeps rule, path and code apart | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/semgrep-fixtures.test.ts` | The semgrep fixtures hold their sinks, the vendored rules exist and the real scan ignores the fixtures. | remove | `semgrep-selftest`; `semgrep-baseline` for the ignore line | empty the rules list in .semgrep/secrets.yml; `node scripts/gates/check-semgrep-fixture.ts` fails. For the ignore line, drop it and run the semgrep scan then `node scripts/gates/check-semgrep-baseline.ts --sarif semgrep.sarif` |
| `scripts/__tests__/semgrep-fp-baseline.test.ts` | semgrep false-positive baseline: declares a probe for every file in the probe set | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/single-worker-suites.test.ts` | a suite that needs one worker keeps it when `VITEST_MAX_WORKERS` asks for more | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/title-rehearsal.test.ts` | title source: a new title reaches every generated output, in a temporary copy | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/verify-runner.test.ts` | the verify step list: runs the same gates as the chain it replaced, plus the DECISIONS index gate | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/staged-tests.test.ts` | staged Vitest selection covers transitive consumers, new locale modules and changed tests | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/staged-tree.test.ts` | isolates the staged snapshot and checks for concurrent changes | keep | this test, run by `test:coverage` | not needed |
| `scripts/__tests__/visual-links-feed-precondition.test.ts` | the links-en baseline depends on the links feed fixture: names the same fixture in the helper, ci.yml and ci:full, and the file exists | keep | this test, run by `test:coverage` | not needed |

## Static test triage

Some tests read the file system instead of exercising behavior.
They open a source, config, workflow or CSS file and assert on its text or on a list of files.
`.claude/rules/tests.md` allows this only where the file itself is the artifact under test, and it requires a `behavioral-test-allow` tag.
This page sorts those tests by what they check and says where each check belongs long term.

### Finding them

Run from the repository root. Each command lists test files.

```sh
git grep -lE "readFileSync|readdirSync|readdir\(|readFile\(|lib/walk|behavioral-test-allow|ls-files" -- '*.test.ts' '*.test.tsx'
git grep -lE "readFileSync" -- '*.test.ts' '*.test.tsx'
git grep -lE "readdirSync|readdir\(" -- '*.test.ts' '*.test.tsx'
git grep -l "behavioral-test-allow" -- '*.test.ts' '*.test.tsx'
```

### Classes

| Class | Meaning |
| ----- | ------- |
| rule | Asserts a repository-wide rule or a documented claim by scanning files |
| layout contract | Asserts a CSS or layout property that jsdom cannot evaluate |
| artifact | The file is the thing under test (a workflow, manifest or config) |
| keep | The file access is test setup, not an assertion about source text |

jsdom is the simulated DOM that Vitest uses. It does not compute the CSS cascade or layout.

### Replacements

- A `scripts/gates` check runs in `pnpm verify` and reports a real property of the tree. It replaces a test that exists only to scan files.
- A browser e2e contract (Playwright, in `tests/`) reads computed style and geometry in a real engine.
- Keep means the test stays as it is.

### Groups

Groups follow the paths each test reads and its file name, not a line-by-line audit. A test that belongs elsewhere moves when its replacement exists.

| Group | Class | Typical tests | Replacement |
| ----- | ----- | ------------- | ----------- |
| Workflow and CI artifacts | artifact | `__tests__/ci/*`, `__tests__/ci/claude-review-ci.test.ts`, `evals/ask/publish-*.test.ts`, `scripts/__tests__/ci-*.test.ts` | A `scripts/gates` check that lints the workflow files. Keep each test until its check lands |
| CSS and layout contracts | layout contract | `__tests__/css/css-*.test.ts`, `__tests__/css/motion-*.test.ts`, `__tests__/css/viewport-tokens.test.ts`, component tests that read CSS | A browser e2e contract that reads computed style and geometry |
| Docs, claims and counts | rule | `app/_composition/SiteHome.section-counts.test.ts`, `__tests__/meta/design-system-doc-counts.test.ts`, `__tests__/meta/docs-*.test.ts`, `features/home/about/ui/About/About.scroll-regions.test.tsx`, `__tests__/*-claims.test.ts` | A `scripts/gates` check that compares the documented number or claim with its source |
| Config, manifests and repo rules | artifact | `__tests__/meta/*` (gitignore, pre-commit hook, layer direction, pnpm overrides), `__tests__/meta/release-age-*.test.ts`, `lib/env.test.ts` | A `scripts/gates` check on the manifest or config. Keep where the read is the only way to see the file |
| Script tests with file system fixtures | keep | `scripts/__tests__/check-*.test.ts`, `ci-full-*.test.ts`, `semgrep-*.test.ts`, `evals/ask/*.test.ts` | Keep. The read or write is setup for the script under test |

## Test overlap ledger

This ledger covers the browser tests of the shell, the contact section and the footer whose behaviour
a unit test also states. A browser test with no unit counterpart is not listed.

A removal needs two things. The browser test asserts nothing that depends on layout, focus, paint,
motion, a network error of the engine or streaming. The unit test fails on the same planted defect.

`keep unit` marks a browser test to remove. A removal needs review.
0 rows are `keep unit`, 41 are `keep both` and 0 are `keep browser`.

### Shell

| Browser test | Unit test | Only the browser shows | Verdict | Reason or planted defect |
| ------------ | --------- | ---------------------- | ------- | ------------------------ |
| `tests/e2e/journeys/shell-ask-failures.spec.ts`: a 500 shows the status line; the three refusals | `features/ask/ui/InteractiveShell/InteractiveShell.stream-states.test.tsx`: prints the status command, a local fallback | The draft returns and a local command still runs after an HTTP refusal. No unit test states both for a 5xx. | keep both | The unit test stops at the error and hint lines. |
| `tests/e2e/journeys/shell-ask-failures.spec.ts`: a failed connection shows the network error line | `features/ask/ui/InteractiveShell/InteractiveShell.transport-failure.test.tsx`: restores the draft and still runs a local command | Each engine rejects `fetch` with its own error. | keep both | Engine behaviour. |
| `tests/e2e/journeys/shell-ask-failures.spec.ts`: a stream that fails mid answer | `features/ask/ui/InteractiveShell/InteractiveShell.stream-partitions.test.tsx`: settles on the same answer and error line | A real chunked `fetch` stream. | keep both | Streaming. |
| `tests/e2e/journeys/shell-answer-announced-once.spec.ts and .settle-paths.spec.ts`: all | `features/ask/ui/InteractiveShell/InteractiveShell.announce-once.test.tsx and .settle-paths.test.tsx`: all | The accessibility tree the engine builds. | keep both | Engine behaviour. |
| `tests/e2e/journeys/shell-stream-stop.spec.ts`: all | `features/ask/ui/InteractiveShell/InteractiveShell.stop-pill.test.tsx`: stops the answer and returns focus to the input | Transport abort and real focus. | keep both | Streaming and focus. |
| `tests/e2e/journeys/ask-states.spec.ts`: Escape stops a pending answer; a silent model times out | `features/ask/ui/InteractiveShell/InteractiveShell.stream-states.test.tsx and InteractiveShell.retry-contract.test.tsx`: stops the answer on Escape; sends the same question twice | Abort of a real `fetch` and a real retry request. | keep both | Streaming. |
| `tests/e2e/journeys/shell-early-input.spec.ts`: both | `features/ask/ui/InteractiveShell/InteractiveShell.hydration.test.tsx`: adopts the typed command; runs an Enter once | Event replay over server markup while chunks load. | keep both | Engine behaviour. |
| `tests/e2e/journeys/shell-stop-visible.spec.ts`: STOP stays in view | `features/ask/ui/InteractiveShell/InteractiveShell.stop-placement.test.tsx`: shows in the answer area | Position, hit testing and size. | keep both | Layout. |
| `tests/e2e/journeys/shell-reveal.spec.ts`: all | `features/ask/ui/InteractiveShell/reveal-shell.dom.test.ts and InteractiveShell.narrow.test.tsx`: scrolls the shell to the nearest edge | Real scroll under sticky bars. | keep both | Scroll and layout. |
| `tests/e2e/journeys/shell-receipt.spec.ts`: all five per width | `features/ask/ui/InteractiveShell/ConversationReceipt.test.tsx`: the matching state of each | Fit, button width, focus, clipboard selection and the engine network error. | keep both | Layout, focus and clipboard. |
| `tests/e2e/journeys/refs-privacy.spec.ts`: privacy lists and forgets; forget stops on 429 | `features/ask/ui/InteractiveShell/InteractiveShell.privacy.test.tsx`: lists request ids; stops at the first 429 | Session storage in the engine. The unit 429 case covers `--all` only. | keep both | Storage, and a single forget on 429 is unstated below. |
| `tests/e2e/journeys/refs-privacy.spec.ts`: the footer signals the last request | `features/home/footer/ui/Footer.receipt.test.tsx`: shows a recorded-request status | The shell and footer islands share the event. | keep both | The unit test mounts the footer alone. |
| `tests/e2e/journeys/shell-pt-states.spec.ts`: a 429 reads in Portuguese; Escape stops | `features/ask/ui/InteractiveShell/InteractiveShell.stream-states.test.tsx`: speaks Portuguese | Page language, focus and abort. | keep both | Focus and streaming. |
| `tests/e2e/journeys/shell-motion-off-answer.spec.ts`: the answer lands whole | `features/ask/ui/InteractiveShell/AnimatedPlaceholder.test.tsx`: shows the static placeholder | Computed animation and frame timing. | keep both | Motion. |
| `tests/e2e/journeys/shell-stream-responsiveness.spec.ts`: both rates | `features/ask/ui/InteractiveShell/InteractiveShell.render-count.test.tsx`: renders once per streamed frame | Key to frame time and long tasks. | keep both | Paint. |
| `features/ask/ui/InteractiveShell/InteractiveShell.e2e.ts`: first line welcome; clear chip | `features/ask/ui/InteractiveShell/InteractiveShell.mobile-hydration.test.tsx`: shows the mobile welcome | Viewport at hydration. | keep both | Layout. |
| `features/ask/ui/InteractiveShell/InteractiveShell.e2e.ts`: toolbar chips fill the prompt; quick commands read as inert | `features/ask/ui/InteractiveShell/InteractiveShell.controls-stream.test.tsx`: inert chip activation | Focus, hover and computed style. | keep both | Focus and paint. |
| `tests/e2e/layout/shell-email-break.spec.ts`: all | `features/ask/ui/InteractiveShell/ShellEmail.test.tsx`: offers a line break after the at sign | Where the engine breaks the line. | keep both | Layout. |
| `tests/e2e/layout/shell-placeholder-fit.spec.ts`: all | `features/ask/ui/InteractiveShell/InteractiveShell.narrow.test.tsx`: rests on the short placeholder | Text width in the real font. | keep both | Fonts and layout. |

### Contact

| Browser test | Unit test | Only the browser shows | Verdict | Reason or planted defect |
| ------------ | --------- | ---------------------- | ------- | ------------------------ |
| `features/contact/ui/ContactForm/ContactForm.e2e.ts`: 2: validation | `features/contact/ui/ContactForm/ContactForm.submitting-and-validation.test.tsx`: focuses a linked summary; with ContactForm.review-fixes-and-store.test.tsx, names and lists the fields | Nothing from the engine. | keep both | No unit test states which field each summary link targets. |
| `features/contact/ui/ContactForm/ContactForm.e2e.ts`: 4: server-error | `features/contact/ui/ContactForm/ContactForm.submitting-and-validation.test.tsx`: focuses a server error, preserves values, and permits a retry | Nothing from the engine. | keep both | No unit test states `aria-disabled="false"` after a failure. |
| `tests/e2e/journeys/contact-recovery.spec.ts`: a 502 delivery_unavailable; a 429 with Retry-After | `features/contact/ui/ContactForm/ContactForm.delivery.test.tsx`: shows localized copy for the error code | Nothing from the engine. | keep both | No unit test states `aria-disabled="false"` after a failure. |
| `tests/e2e/journeys/contact-recovery.spec.ts`: a server error keeps the text, and the resubmit delivers it | `features/contact/ui/ContactForm/ContactForm.submitting-and-validation.test.tsx`: permits a retry | Focus on the success panel in the engine. | keep both | Focus. |
| `tests/e2e/journeys/contact-delivery.spec.ts`: queued and happy | `features/contact/ui/ContactForm/ContactForm.delivery.test.tsx`: announces queued without success | The menu path to a lazy form and one POST. | keep both | Hydration timing. Named in the lessons. |
| `tests/e2e/journeys/contact-early-send.spec.ts`: one click while the form chunk is held | `features/contact/ui/ContactForm/ContactForm.hydration.test.tsx`: adopts the text in the server-rendered fields | Click replay while the chunk is held. | keep both | Engine behaviour. |
| `tests/e2e/journeys/contact-states.spec.ts`: contact form before it hydrates | `features/contact/ui/ContactForm/ContactForm.server-markup.test.tsx and ContactForm.hydration.test.tsx`: posts to a javascript action; adopts typed text | Native submit and replay in the engine. | keep both | Engine behaviour. |
| `tests/e2e/journeys/contact-states.spec.ts`: JavaScript off; loading label | `features/contact/ui/ContactSection/ContactSection.test.tsx`: inside a noscript element; labels the panel as loading | Visibility with scripting off and on. | keep both | CSS and engine behaviour. |
| `tests/e2e/journeys/contact-states.spec.ts`: status line; error growth; L6 busy button | `features/contact/ui/ContactForm/ContactForm.locale-and-server-message.test.tsx`: keeps it as wide as the longest label | Row height and button width. | keep both | Layout. |
| `tests/e2e/journeys/contact-states.spec.ts`: E5, E6, E7 boards | `features/contact/ui/ContactForm/ContactResult.test.tsx and ContactForm.locale-and-server-message.test.tsx`: queued state; field errors | Focus, font size, position and color. | keep both | Focus and paint. |
| `tests/e2e/journeys/contact-error-a11y.spec.ts`: all | `features/contact/ui/ContactForm/ContactForm.accessibility.test.tsx and ContactForm.refocus.test.tsx`: failure summary takes focus | Tab order and the axe audit on painted styles. | keep both | Focus and paint. |
| `tests/e2e/journeys/contact-propose.spec.ts`: all | `features/contact/ui/ContactForm/ContactForm.propose-race.test.tsx`: a time proposed while the message is being sent | Two lazy islands and a held chunk. | keep both | Hydration timing. |
| `tests/e2e/journeys/contact-timezone.spec.ts`: keyboard pick; Escape; option click; on a phone link | `features/contact/ui/ContactTimezone/ContactTimezone.combobox.test.tsx and ContactTimezone.propose.test.tsx`: the matching case | Native key, pointer and focus handling. | keep both | Focus. |
| `tests/e2e/journeys/contact-timezone.spec.ts`: propose appends the slot; clocks tick | `features/contact/ui/ContactTimezone/ContactTimezone.propose.test.tsx and ContactTimezone.status.test.tsx`: appends through the store; ticks in view | The panel wired to the live form, and a real IntersectionObserver. | keep both | The unit tests use a store and a stub. |
| `features/contact/ui/ContactSection/ContactSection.e2e.ts`: columns, stacking, touch targets, clocks | `features/contact/ui/ContactSection/ContactSection.css.test.ts`: splits the row at the golden ratio; stacks on phones | The rendered boxes. | keep both | Layout. The unit tests read CSS text only. |
| `features/contact/ui/ContactSection/ContactSection.e2e.ts`: channels block; panel holds no channel; copy control; error summary | `features/contact/ui/ContactSection/ContactSection.test.tsx`: renders a channels block; keeps the channels out of the panel | Visibility, position, lazy mount and focus ring. | keep both | Layout and paint. |

### Footer

| Browser test | Unit test | Only the browser shows | Verdict | Reason or planted defect |
| ------------ | --------- | ---------------------- | ------- | ------------------------ |
| `features/home/footer/ui/Footer.e2e.ts`: site tree without JavaScript; phone accordion | `features/home/footer/ui/Footer.test.tsx`: renders both cards; one exclusive accordion | Navigation to the target and `details` exclusivity in the engine. | keep both | Engine behaviour. |
| `features/home/footer/ui/Footer.e2e.ts`: reboots in place; R ignores editable targets | `features/home/footer/ui/Footer.test.tsx`: ignores editors, modifier keys and repeats | Real focus, scroll and key events. | keep both | Focus and scroll. |
| `features/home/footer/ui/Footer.e2e.ts`: netstat links and R key target | `features/home/footer/ui/Footer.test.tsx`: offers every netstat endpoint as a link | The 44px key size. | keep both | Layout. |
| `features/home/footer/ui/Footer.e2e.ts`: sections seen reaches every section | `features/home/footer/ui/session-counters.test.tsx`: writes the count of distinct sections | A real IntersectionObserver over real section heights. | keep both | Scroll and layout. |
| `features/home/footer/ui/Footer.reboot-touch.e2e.ts`: both, per locale | `features/home/footer/ui/Footer.reboot-touch.test.tsx`: carries the tap wording | Which wording the pointer media query shows. | keep both | CSS. |
| `tests/e2e/journeys/cross-cutting.spec.ts`: footer is server-rendered and boot output is decorative | `features/home/footer/ui/Footer.test.tsx`: renders both cards without running client effects | JavaScript off document and focus after reboot. | keep both | Focus. |

## Cross-browser ledger

Each browser test tagged `@cross-browser` runs on the Chromium, mobile Chromium and both WebKit
page projects. This ledger states, per spec file, whether the tag is needed.

A spec keeps the tag when its result can depend on the engine: layout, fonts, focus, scroll,
motion, dialogs, clipboard, streaming, CSP or storage. It drops the tag when it asserts only server
markup, HTTP headers, JSON or logic that no engine can change. In doubt, it keeps the tag.

A verdict covers a whole file, because `__tests__/ci/e2e-matrix-coverage.test.ts` requires every
test of a tagged file to carry the tag. A dropped test still runs on `chromium`. Component specs
(`*.e2e.ts`) run on every components project, so the tag does not apply to them.

The counts are tests per project before any drop. 107 files keep the tag (1494 tests).
3 files drop it (51 tests).

| File | Describe or test | Tests | Verdict | Reason |
| ---- | ---------------- | ----- | ------- | ------ |
| `tests/e2e/contracts/csp-report-delivery.spec.ts` | csp violation reports; csp violation reports through report-uri | 2 | keep | CSP report delivery differs per engine: Reporting API on Chromium, report-uri on WebKit. |
| `tests/e2e/contracts/csp-report-only-delivery.spec.ts` | csp report-only policy; csp report-only probe | 2 | keep | CSP violation events and report delivery differ per engine. |
| `tests/e2e/contracts/design-system-hydration.spec.ts` | the hydration check fails with its own cause | 4 | keep | Reads console and page errors raised during hydration. Each engine words and raises them itself. |
| `tests/e2e/contracts/design-system-route-reads.spec.ts` | every design-system route reads every passive property on one navigation | 25 | keep | Checks that the sidebar and lists are visible at the project width, which is CSS layout. |
| `tests/e2e/contracts/design-system-toc-targets.spec.ts` | the on-this-page check names the route and the element when a link cannot reach a heading; the on-this-page check diagnoses malformed server HTML | 8 | drop | Queries ids, hrefs and textContent in the parsed document. No layout, style or visibility read. |
| `tests/e2e/contracts/glyph-coverage.spec.ts` | every glyph is drawn by a self-hosted face | 30 | keep | Fonts. The tests skip on WebKit and run on the mobile Chromium project, where the phone layout draws other text. |
| `tests/e2e/contracts/goto-settled-stall.spec.ts` | a navigation that stalls on a subresource | 1 | keep | Parser blocking and request events come from the engine network stack. |
| `tests/e2e/contracts/hydration-mismatch.spec.ts` | home hydration matches the server render | 16 | keep | Hydration runs in the engine, with its locale, time zone and date formatting. |
| `tests/e2e/contracts/indexability-contract.spec.ts` | indexability contract over the sitemap; indexability contract over every app route | 35 | drop | Reads status codes, redirect headers, the sitemap XML and head elements. No engine changes them. |
| `tests/e2e/contracts/links-degraded.spec.ts` | /links with JavaScript off; /links with JavaScript on and MOTION off; and 2 more | 6 | keep | Phone layout, JavaScript off rendering, popup and localStorage. |
| `tests/e2e/contracts/navigation-stall-controls.spec.ts` | the navigation stall guard leaves real failures alone | 8 | keep | Holds the WebKit-only navigation stall wrapper. |
| `tests/e2e/contracts/no-js-controls.spec.ts` | / at 1280px offers no button that needs JavaScript; / at 375px offers no button that needs JavaScript; and 26 more | 28 | keep | Engine dependent: layout boxes, media emulation, JavaScript off. |
| `tests/e2e/contracts/no-js.spec.ts` | home with JavaScript off; home with JavaScript off and the system asking for reduced motion; and 1 more | 13 | keep | Engine dependent: layout boxes, computed style or paint, motion, scroll. |
| `tests/e2e/contracts/observability-smoke.spec.ts` | observability smoke | 8 | drop | Calls API routes with the request fixture. No page and no engine runs. |
| `tests/e2e/contracts/render-everything-walk.spec.ts` | renderEverything walks content that arrives while it scrolls | 4 | keep | Scroll, IntersectionObserver delivery and paint. |
| `tests/e2e/contracts/shared-header-reference.spec.ts` | the header reference names what the content declares, not what another page shows | 6 | keep | Reads which header controls are visible per width, which is CSS layout. |
| `tests/e2e/contracts/shell-hydration.spec.ts` | the server-rendered shell survives hydration | 2 | keep | Engine dependent: layout boxes, motion, media emulation, hydration timing. |
| `tests/e2e/contracts/shell-nojs.spec.ts` | the interactive shell with JavaScript off | 3 | keep | Engine dependent: layout boxes, media emulation, JavaScript off. |
| `tests/e2e/contracts/streamed-settle.spec.ts` | settling the streamed boundaries; settling while a subresource never answers; and 1 more | 5 | keep | Engine dependent: layout boxes, dialog or drawer, streaming or request handling, hydration timing. Named in the lessons or the Linux gate list. |
| `tests/e2e/contracts/vitals-isolation.spec.ts` | every browser context of a test answers the vitals beacon itself | 7 | keep | sendBeacon interception by context routes differs per engine. |
| `tests/e2e/contracts/word-scope.spec.ts` | the word helpers measure the region they are given; the per-element orphan helper measures the elements it is given | 15 | keep | Line boxes and word breaks are engine layout. |
| `tests/e2e/journeys/contact-delivery.spec.ts` | contact delivery: queued; contact delivery: happy | 2 | keep | Engine dependent: motion, streaming or request handling. Named in the lessons or the Linux gate list. |
| `tests/e2e/journeys/contact-early-send.spec.ts` | a send click before the contact form commits is not lost | 1 | keep | Engine dependent: streaming or request handling, hydration timing. Named in the lessons or the Linux gate list. |
| `tests/e2e/journeys/contact-error-a11y.spec.ts` | the contact form error state at desktop; the contact form error state at 390; and 1 more | 8 | keep | Engine dependent: focus and keyboard, layout boxes, motion, scroll. |
| `tests/e2e/journeys/contact-error-own-viewport.spec.ts` | the contact error summary at the profile viewport | 1 | keep | Keyboard submit, focus and the computed outline of the focused summary depend on the engine. |
| `tests/e2e/journeys/contact-propose.spec.ts` | a time proposed from the timezone panel reaches the contact message | 3 | keep | Engine dependent: focus and keyboard, layout boxes, motion, scroll. |
| `tests/e2e/journeys/contact-recovery.spec.ts` | contact failure recovery, en; contact failure recovery, pt | 6 | keep | Engine dependent: focus and keyboard, layout boxes, motion, scroll. |
| `tests/e2e/journeys/contact-states.spec.ts` | contact form with JavaScript off; contact section with JavaScript on; and 4 more | 36 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. |
| `tests/e2e/journeys/contact-timezone.spec.ts` | contact timezone panel, visitor in Berlin; contact timezone panel, visitor in São Paulo; and 2 more | 16 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, scroll. |
| `tests/e2e/journeys/cross-cutting.spec.ts` | footer is server-rendered and boot output is decorative under reduced motion; cross-cutting | 10 | keep | Engine dependent: focus and keyboard, computed style or paint, fonts, motion. Named in the lessons or the Linux gate list. |
| `tests/e2e/journeys/error-states.spec.ts` | the 404 heading takes focus for the announcement without painting a ring; the 404 page does not scroll when its content fits at 320x700; and 5 more | 10 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, scroll. |
| `tests/e2e/journeys/leave-with-pending-chunk.spec.ts` | leaving the home while a section script is loading opens the next page | 1 | keep | Engine dependent: scroll, streaming or request handling. |
| `tests/e2e/journeys/links.spec.ts` | shows no next-video teaser or launch status once the channel has a latest video; /links link-in-bio; and 1 more | 17 | keep | Engine dependent: layout boxes, computed style or paint, fonts, motion. |
| `tests/e2e/journeys/mixer-keyboard.spec.ts` | Tab walks every mixer control in order, each shows a focus ring, and focus leaves; Shift+Tab from the first control leaves the mixer backwards; and 1 more | 3 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. |
| `tests/e2e/journeys/mixer-skip-link.spec.ts` | the skip link shows a focus ring and moves focus past every mixer control | 1 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. |
| `tests/e2e/journeys/motion-switch.spec.ts` | the MOTION switch is the only motion control | 4 | keep | Engine dependent: computed style or paint, motion, scroll, dialog or drawer. Named in the lessons or the Linux gate list. |
| `tests/e2e/journeys/offline-chunk-recovery.spec.ts` | keeps the original home page when the contact script fails offline | 1 | keep | Engine dependent: scroll, streaming or request handling. |
| `tests/e2e/journeys/reading-views.spec.ts` | reading views | 6 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/journeys/refs-privacy.spec.ts` | request refs and privacy | 5 | keep | Engine dependent: focus and keyboard, layout boxes, scroll, media emulation. |
| `tests/e2e/journeys/section-menu.spec.ts` | pictures are asked for only when the menu opens, then for the shown window; the window follows the focused name and keeps it; and 6 more | 8 | keep | Engine dependent: focus and keyboard, dialog or drawer, motion, lazy image loading. |
| `tests/e2e/journeys/server-error-recovery.spec.ts` | route error boundary, en; route error boundary, pt; and 2 more | 20 | keep | Engine dependent: focus and keyboard, layout boxes, motion, media emulation. |
| `tests/e2e/journeys/shell-answer-announced-once.settle-paths.spec.ts` | a partial answer that ends early reaches the accessibility tree once | 2 | keep | Engine dependent: motion, streaming or request handling, accessibility tree. |
| `tests/e2e/journeys/shell-answer-announced-once.spec.ts` | the streamed answer reaches the accessibility tree once (MOTION off); the streamed answer reaches the accessibility tree once (MOTION on); and 1 more | 3 | keep | Engine dependent: motion, streaming or request handling, accessibility tree. |
| `tests/e2e/journeys/shell-ask-failures.spec.ts` | a stream that fails mid answer; a request that fails before any answer; and 1 more | 7 | keep | Engine dependent: motion, streaming or request handling. |
| `tests/e2e/journeys/shell-input-states.spec.ts` | shell input states | 5 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. |
| `tests/e2e/journeys/shell-motion-off-answer.spec.ts` | with MOTION off the answer lands whole and the carets stay still | 1 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. |
| `tests/e2e/journeys/shell-pt-states.spec.ts` | the shell on the Portuguese page | 3 | keep | Engine dependent: focus and keyboard, motion, streaming or request handling. |
| `tests/e2e/journeys/shell-receipt.spec.ts` | at 320px (en, MOTION off) the receipt; at 375px (pt) the receipt; and 2 more | 24 | keep | Engine dependent: focus and keyboard, layout boxes, motion, clipboard. |
| `tests/e2e/journeys/shell-reveal.spec.ts` | new shell output at 320x640; new shell output on desktop | 4 | keep | Engine dependent: layout boxes, motion, scroll, media emulation. |
| `tests/e2e/journeys/shell-stop-visible.spec.ts` | at 320px STOP stays in view and clickable after the feed scrolls to the top mid-stream; at 375px STOP stays in view and clickable after the feed scrolls to the top mid-stream | 2 | keep | Engine dependent: focus and keyboard, layout boxes, motion, scroll. |
| `tests/e2e/journeys/shell-stream-responsiveness.spec.ts` | typing and Escape stay responsive while an answer streams (CPU 1x); typing and Escape stay responsive while an answer streams (CPU 4x) | 2 | keep | Engine dependent: focus and keyboard, layout boxes, motion, streaming or request handling. |
| `tests/e2e/journeys/shell-stream-stop.spec.ts` | stopping a real chunked answer | 4 | keep | Engine dependent: focus and keyboard, motion, streaming or request handling. |
| `tests/e2e/journeys/to-top-scroll-direction.spec.ts` | the back-to-top tab shows only on a scroll up | 2 | keep | Engine dependent: layout boxes, computed style or paint, motion, scroll. |
| `tests/e2e/journeys/visitor-journey.spec.ts` | one visitor session: drawer, shell, contact, language switch, CV and links | 1 | keep | Engine dependent: focus and keyboard, motion, dialog or drawer, streaming or request handling. |
| `tests/e2e/layout/about-single-column.spec.ts` | About is one column | 12 | keep | Engine dependent: layout boxes, computed style or paint, media emulation. |
| `tests/e2e/layout/bars-large-text.spec.ts` | at twice the text size the bars leave half of the screen to the page; at twice the text size the bottom bar is two whole rows and opens the menu; and 16 more | 88 | keep | Engine dependent: layout boxes, fonts, computed style or paint. |
| `tests/e2e/layout/career-wrap.spec.ts` | / career place, work mode and dates never wrap inside a unit at 320; / career place, work mode and dates never wrap inside a unit at 375; and 10 more | 14 | keep | Engine dependent: layout boxes, computed style or paint, media emulation, accessibility tree. |
| `tests/e2e/layout/command-wrap.spec.ts` | / git log command never wraps inside a flag at 320; / git log command never wraps inside a flag at 360; and 4 more | 6 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/contact-chrome-axis.spec.ts` | the contact window bar centres its labels on the bar axis at 320px; the contact window bar centres its labels on the bar axis at 360px; and 3 more | 5 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/layout/contact-summary-rhythm.spec.ts` | / at 320px: the error summary lines sit at the text rhythm; / at 375px: the error summary lines sit at the text rhythm; and 4 more | 6 | keep | Engine dependent: layout boxes, computed style or paint, motion, scroll. |
| `tests/e2e/layout/cv-layout.spec.ts` | /cv layout; /pt/cv layout | 22 | keep | Engine dependent: layout boxes, computed style or paint, motion, scroll. |
| `tests/e2e/layout/design-system-pages.spec.ts` | /design-system: on-this-page sits after the intro on a phone and beside it on a wide screen; /design-system/tokens: on-this-page sits after the intro on a phone and beside it on a wide screen; and 93 more | 95 | keep | Engine dependent: layout boxes, computed style or paint, media emulation. |
| `tests/e2e/layout/design-system-words.spec.ts` | /design-system at 320px breaks identifiers only after an underscore; /design-system at 375px breaks identifiers only after an underscore; and 58 more | 60 | keep | Engine dependent: layout boxes, motion, media emulation. |
| `tests/e2e/layout/dock-labels.spec.ts` | the pt dock keeps every label apart and marks the English term at 320; the pt dock keeps every label apart and marks the English term at 390; and 1 more | 3 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/dock-text-spacing.spec.ts` | / at 320px; / at 375px; and 4 more | 6 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/drawer-dock-narrow.spec.ts` | dock and drawer at 320x568, en; dock and drawer at 320x568, pt | 14 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. Named in the lessons or the Linux gate list. |
| `tests/e2e/layout/email-focus-ring.spec.ts` | the focused email link at 320px; the focused email link at 375px; and 1 more | 6 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, scroll. |
| `tests/e2e/layout/error-pages-alignment.spec.ts` | /this-route-does-not-exist at 320; /this-route-does-not-exist at 390; and 6 more | 16 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/error-pages-fit.spec.ts` | the 404 page at 320x700 | 4 | keep | Engine dependent: layout boxes, computed style or paint, media emulation. |
| `tests/e2e/layout/guitar-eq.spec.ts` | names the plot with the EQ bands for assistive technology; lays the strip out with grid and flex, never absolute positioning; and 7 more | 24 | keep | Engine dependent: layout boxes, computed style or paint, motion, scroll. |
| `tests/e2e/layout/guitar-mobile.spec.ts` | stacked signal arrows stay between the nodes at 390px; stacked signal arrows stay between the nodes at 767px; and 10 more | 22 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/layout/header-large-text.spec.ts` | every bar control stays whole and on screen as text grows; the menu reaches every link the header drops for large text; and 1 more | 30 | keep | Engine dependent: layout boxes, fonts, computed style or paint. |
| `tests/e2e/layout/header-text-size.spec.ts` | at normal text size the header stays with the reader; a half parsed bottom bar does not stretch the entries it has; and 1 more | 22 | keep | Engine dependent: layout boxes, fonts. |
| `tests/e2e/layout/hero-layout.spec.ts` | hero desktop layout; hero mobile layout | 10 | keep | Engine dependent: layout boxes, computed style or paint, media emulation. |
| `tests/e2e/layout/hero-stat-label-words.spec.ts` | / at 320px keeps every hero stat label word whole; / at 360px keeps every hero stat label word whole; and 14 more | 16 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/identity-orphans.spec.ts` | /cv .reading-role at 320px never ends on a lone short word; /cv .reading-role at 375px never ends on a lone short word; and 22 more | 24 | keep | Engine dependent: layout boxes, motion, media emulation. |
| `tests/e2e/layout/leading-integrity.spec.ts` | line boxes are whole pixels | 10 | keep | Engine dependent: computed style or paint. Named in the lessons or the Linux gate list. |
| `tests/e2e/layout/links-chrome-alignment.spec.ts` | /links at 320; /links at 390; and 6 more | 16 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/links-lines-narrow.spec.ts` | /links at 320px keeps every host on one line, left under its label when stacked; /links at 375px keeps every host on one line, left under its label when stacked; and 11 more | 13 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/mixer-mobile.spec.ts` | the DAW mixer shares the guitar module and has no section of its own; the guitar and mixer module keeps the page inside the viewport at 320px; and 22 more | 25 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/layout/mixer-plugin-state-colour.spec.ts` | desktop mixer at 1280px; mobile mixer at 390px | 4 | keep | Engine dependent: layout boxes, computed style or paint, motion, scroll. |
| `tests/e2e/layout/mobile-reflow.spec.ts` | dock items keep one height and one-line labels at 320 (/); dock items keep one height and one-line labels at 320 (/pt); and 4 more | 15 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/layout/module-estimate-drift.spec.ts` | deferred module estimates | 18 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/page-end-clearance.spec.ts` | the home page ends one section step above the dock; the back-to-top button floats clear of the right edge and the dock; and 1 more | 16 | keep | Engine dependent: layout boxes, motion, scroll, media emulation. |
| `tests/e2e/layout/palette-discipline.spec.ts` | active language is not the HIRE fill at 1280; active language is not the HIRE fill at 390; and 3 more | 14 | keep | Engine dependent: layout boxes, computed style or paint, motion, dialog or drawer. |
| `tests/e2e/layout/pt-hero-boot.spec.ts` | / desktop boot log is written in en; / mobile boot log is written in en on one line each at 390; and 5 more | 7 | keep | Engine dependent: layout boxes, computed style or paint, motion, media emulation. |
| `tests/e2e/layout/reading-inline-gap.spec.ts` | /cv: the contact links sit one spacing step apart, stacked or side by side; /pt/cv: the contact links sit one spacing step apart, stacked or side by side | 2 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/reading-orphans.spec.ts` | reading views never end a block on a lone short token on a phone; reading views never end a block on a lone short token on a narrow desktop window; and 1 more | 28 | keep | Engine dependent: layout boxes, motion, media emulation. |
| `tests/e2e/layout/reading-shell.spec.ts` | reading views share the home header; print hides the shell | 34 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, media emulation. Named in the lessons or the Linux gate list. |
| `tests/e2e/layout/route-surfaces.spec.ts` | a hovered /links playlist card stays opaque; route surfaces are opaque | 61 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/safe-zone.spec.ts` | every page content sits on the header safe zone; reading pages start every block on the left edge and fill the zone with the aside | 16 | keep | Engine dependent: layout boxes, computed style or paint, media emulation. |
| `tests/e2e/layout/section-menu-pictures.spec.ts` | nothing of the menu is fetched before it opens, at 390 and 1280 wide, en and pt; pictures arrive one at a time, with data saving on and off | 6 | keep | Engine dependent: network requests, layout boxes. |
| `tests/e2e/layout/section-menu-window.spec.ts` | the phone menu keeps its spacing at 320 and 390 wide, en and pt | 4 | keep | Engine dependent: layout boxes, fonts, dialogs. |
| `tests/e2e/layout/section-surfaces.spec.ts` | home section surfaces are opaque | 20 | keep | Engine dependent: layout boxes, media emulation. |
| `tests/e2e/layout/section-visual-order.spec.ts` | sections read top to bottom in DOM order at 320px; sections read top to bottom in DOM order at 390px; and 2 more | 4 | keep | Engine dependent: layout boxes, scroll, media emulation. |
| `tests/e2e/layout/shared-header.spec.ts` | the header is the one banner landmark and the dock menu claims no current location; en header at desktop; and 6 more | 65 | keep | Engine dependent: layout boxes, scroll, dialog or drawer, media emulation. |
| `tests/e2e/layout/shell-answer-height.spec.ts` | at 320px the shell section keeps its height when a short answer lands with a real request id; at 375px the shell section keeps its height when a short answer lands with a real request id; and 5 more | 7 | keep | Engine dependent: focus and keyboard, layout boxes, motion, scroll. |
| `tests/e2e/layout/shell-chrome-axis.spec.ts` | the shell window bar centres its labels on the bar axis at 320px; the shell window bar centres its labels on the bar axis at 360px; and 3 more | 5 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/layout/shell-email-break.spec.ts` | an email address in the shell at 305px (en); an email address in the shell at 305px (pt); and 10 more | 24 | keep | Engine dependent: layout boxes, motion, media emulation, streaming or request handling. |
| `tests/e2e/layout/shell-input-row-stable.spec.ts` | at 390px the input row stays put from send to answered; at 768px the input row stays put from send to answered; and 1 more | 3 | keep | Engine dependent: layout boxes, motion, scroll, media emulation. |
| `tests/e2e/layout/shell-label-wrap.spec.ts` | shell control labels at 320px (en); shell control labels at 320px (pt); and 8 more | 30 | keep | Engine dependent: layout boxes, motion, media emulation, streaming or request handling. |
| `tests/e2e/layout/shell-placeholder-fit.spec.ts` | the shell placeholder at 320px (en); the shell placeholder at 320px (pt); and 6 more | 16 | keep | Engine dependent: layout boxes, motion, scroll, media emulation. |
| `tests/e2e/layout/shell-privacy-rhythm.spec.ts` | at 320px the shell privacy email keeps a 44px target without stretching its line; at 375px the shell privacy email keeps a 44px target without stretching its line; and 2 more | 4 | keep | Engine dependent: layout boxes, computed style or paint, scroll, media emulation. |
| `tests/e2e/layout/shell-reference-wrap.spec.ts` | at 320px the request reference stays inside the feed; at 375px the request reference stays inside the feed; and 2 more | 4 | keep | Engine dependent: layout boxes, motion, media emulation, streaming or request handling. |
| `tests/e2e/layout/shell-stop-pill.spec.ts` | at 320px (en, MOTION off) the stop pill; at 375px (pt) the stop pill; and 4 more | 14 | keep | Engine dependent: focus and keyboard, layout boxes, computed style or paint, motion. |
| `tests/e2e/layout/shell-stop-time-width.spec.ts` | the stop pill timer at 320px; the stop pill timer at 1280px | 4 | keep | Engine dependent: layout boxes, motion, media emulation, streaming or request handling. |
| `tests/e2e/layout/shell-tablet-answer.spec.ts` | at 768px the shell goes from thinking to answered without overflow or a height change | 1 | keep | Engine dependent: layout boxes, motion, media emulation, streaming or request handling. |
| `tests/e2e/layout/to-top-content-clearance.spec.ts` | the back-to-top button never covers shell or contact content | 9 | keep | Engine dependent: layout boxes, motion, scroll, media emulation. |
| `tests/e2e/layout/type-scale.spec.ts` | type scale | 40 | keep | Engine dependent: layout boxes, computed style or paint, media emulation. |
| `tests/e2e/layout/word-integrity.spec.ts` | no word breaks across two lines on a phone; no word breaks across two lines on a narrow desktop window | 54 | keep | Engine dependent: layout boxes, motion, media emulation, streaming or request handling. |
