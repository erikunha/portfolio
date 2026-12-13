# Workflows

> Local development, build, testing, CI/CD, releases, and debugging - from scratch.

## Prerequisites

- Use `.nvmrc` for the local Node version. `package.json` accepts `^22.22.2 || ^24.15.0 || >=26.0.0`, requires pnpm 10+, and pins the package manager to `pnpm@10.34.9`.
- Install: `pnpm install` (CI uses `--frozen-lockfile`). One lifecycle script runs with it: `prepare` installs the Husky hooks through `scripts/install/prepare-hooks.ts` (skipped when `CI`, `VERCEL` or `NODE_ENV=production` is set). pnpm also applies `patches/next@16.5.0.patch`, which empties Next's two legacy polyfill bundles (the site targets modern browsers; left in place they push `bundle-check` past its cap and trip the Lighthouse Performance legacy JavaScript insight). A Next bump needs the patch regenerated with `pnpm patch next@<version>` and `pnpm patch-commit`; `scripts/__tests__/next-polyfill-patch.test.ts` fails until it is.
- For full local runs you'll want the env vars in `.env.example` (Upstash, AI Gateway, Resend, PSI). The public pages have fallbacks for missing services. API behavior differs: ask budget reservation requires Redis and fails closed; contact storage also fails closed. See doc 05 for individual failure modes.

## Local development

| Command                         | Purpose                                              |
| ------------------------------- | ---------------------------------------------------- |
| `pnpm dev`                      | Turbopack dev server                                 |
| `pnpm build`                    | production build (PPR)                               |
| `pnpm start`                    | serve the production build                           |
| `pnpm check` / `pnpm check:fix` | Biome lint + format                                  |
| `pnpm typecheck`                | `tsgo --noEmit` (strict, TypeScript native compiler) |

> **Gotcha:** `pnpm build` rewrites `next-env.d.ts`'s route-types import to the prod path; `pnpm dev` rewrites it back. Inspect any `next-env.d.ts` diff after switching build modes before deciding whether to keep it.

## The verify chain (the local CI mirror)

`pnpm verify` runs the full static gate set (also the heart of pre-push). `scripts/ci/verify.ts` runs the steps in parallel (cap 4, `--concurrency <n>`); `test:coverage` waits for `typecheck`, and every other step is independent. One table prints, a failed step shows its output, and any failure exits 1:

```
typecheck, then test:coverage (Vitest with the coverage thresholds)
check (Biome, warnings fail), validate-content, check:client-naming,
check:shell-dom-writes, check:css-ownership, check:dep-pinning, check:dependency-vetting,
check:harness-size, check:component-docs, check:section-order, check:doc-drift,
check:decisions-index, check:no-dashes, check:detect-changes-paths, check:test-integrity,
lint:contrast, lint:css-tokens
```

Two `quality-fast` steps stay CI-only: the branch-name lint (the pre-push hook enforces it) and the commit-message lint (the commit-msg hook).

`pnpm ci:local` == `pnpm verify`. `pnpm ci` == `verify + build + bundle-check + route-js-check`. Before opening a PR, also run `pnpm bundle-check`, `pnpm route-js-check`, and `pnpm gates:runtime`.

### The gate scripts (what each protects)

| Script                 | Enforces                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `validate-content`     | every `content/*.ts` Zod schema parses (build gate)                                              |
| `check:client-naming`  | client directive files use `*.client.*`, a `/client/` directory, or an App Router error filename |
| `check:shell-dom-writes` | no `createElement`, `appendChild`, `insertAdjacentHTML`, `textContent` or `innerHTML` write in `components/client/InteractiveShell/` outside the placeholder typewriter |
| `check:css-ownership`  | every `.hero-*` selector rule lives in `app/css/components-hero.css`; hero `@keyframes` may stay in other partials |
| `check:test-integrity` | no focused test, no test without an assertion, no skip without a reason                          |
| `check:dep-pinning`    | no `latest`/`*`/tag deps or open overrides                                                                       |
| `check:dependency-vetting` | every direct dependency has a purpose and license in `dependency-vetting.json`; the installed license matches it; an install script needs `pnpm.onlyBuiltDependencies` or `pnpm.ignoredBuiltDependencies` |
| `check:harness-size`   | `AGENTS.md` and `CLAUDE.md` within the line budgets in `scripts/gates/harness-size.json`               |
| `check:section-order`  | no `#sec-*` rule reorders a section with CSS `order`, and every `#sec-*` selector matches a rendered id |
| `check:detect-changes-paths` | every git-tracked root, `scripts/` and `.github/actions/` file is listed in `AI_PATHS`, `APP_PATHS`, `UI_PATHS`, `CONTACT_PATHS` or `IGNORED_PATHS`, so a new file cannot skip a gated job; `AI_PATHS` is the import closure of the ask route and eval runner plus a short manual list |
| `check:doc-drift`      | `ARCHITECTURE.md` directory-tree paths exist on disk, and every `pnpm` script a Markdown or MDX file names is defined in `package.json` (`DECISIONS.md` is skipped) |
| `check:no-dashes`      | no tracked text file holds an em or en dash, apart from the `next dev` block in `AGENTS.md` |
| `lint:css-tokens`      | fails on: a raw color in CSS and TSX (hex, `rgb`, `hsl`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color()`) outside `app/css/theme.css` and the named allowlist; a `bg-`, `text-` or `border-` black or white utility in TSX; a literal `z-index` or `--z-*` declaration outside the scale in `theme.css`; a focus rule that writes its own ring instead of `--focus-ring` on `:focus-visible`; an arbitrary value in TSX equal to a token in the same namespace; a removed ordinal palette name (`primary`, `secondary`, `tertiary`, `quinary` or `senary` with a step, or a `glow-NN` stop); an `@theme` token with no consumer (a `-*: initial` reset excepted) |
| `lint:contrast`        | documented text/surface pairs meet WCAG AA                                                       |
| `check:component-docs` | each DS component has a primitive page with a props table and an index link                     |
| `bundle-check`         | exact gzip bytes of all client chunks ≤ 220KB (duplicates count, empty build fails)              |
| `route-js-check`       | every manifest route ≤ 165.4KB total first-load JS; app-owned split reported                     |
| `gates:critical-bytes` | each prerendered document and render-blocking stylesheet stays inside its committed network rounds |
| `gates:flight-payload` | the flight payload inlined in `/` and `/pt` stays under its brotli budget (44 and 45.7 KB)       |

`check:dependency-vetting` reads the installed `package.json` of each direct dependency (`dependencies`, `devDependencies`, `optionalDependencies`). It fails on a dependency with no entry, an entry for a package that left `package.json`, an entry with no purpose, an installed license that differs from the recorded one, and a `preinstall`, `install` or `postinstall` script on a package outside `pnpm.onlyBuiltDependencies`. A license change on upgrade therefore needs the recorded license updated, which is the re-vetting step. Vulnerabilities and GPL/AGPL licenses are not checked there: the `dependency-review` job already blocks high-severity advisories and `GPL-3.0`, `AGPL-3.0` and `GPL-2.0` on pull requests.

`check:section-order` runs both directions: no rule in `app/css` may reorder a section with the CSS `order` property, so the visual order always equals the DOM order, and every `#sec-*` selector in `app/css` must match an id some source renders, so a deleted section cannot leave dead rules behind.

## Running CI locally before a push

`pnpm ci:full` (`scripts/ci/ci-full.ts`) runs the checks CI runs, on this machine, one stage at a time. Nothing runs in parallel and, by default, no container is involved: it uses the host's Node, browsers and fonts. `--linux` adds the Linux e2e stages, which run in Docker (below). Each stage's output streams to the terminal, the run stops at the first failed stage, and a table of passed, failed and not-run stages with their durations ends the run.

Stages, in order:

1. `ci:local`: the verify steps (Biome, types, content, gates, unit tests with coverage).
2. commitlint over `base..HEAD`, the gitleaks fixture self-test, gitleaks over the full history.
3. Audit, tool pins, the mutation canary, and the Semgrep self-test and false-positive baseline when the install matches the pin.
4. Build, `bundle-check`, `route-js-check`, `gates:critical-bytes`, `gates:flight-payload`.
5. a11y.
6. Functional e2e, one project at a time, two workers.
7. Visual on chromium, then chromium-mobile, with no Argos upload.
8. design-system-components on chromium.
9. Lighthouse desktop, then mobile, with the report written to disk.
10. With `--linux` only: the Linux e2e stages `linux-e2e-webkit-desktop`, `linux-e2e-webkit-mobile`, `linux-e2e-webkit-desktop-components`, `linux-e2e-webkit-mobile-components` and `linux-e2e-chromium`. With `--linux=all` also `linux-e2e-chromium-mobile`, `linux-e2e-chromium-components` and `linux-e2e-chromium-mobile-components`, so the stages are the eight projects of the `e2e-functional` matrix (`LINUX_PROJECTS` and `LINUX_ALL_ONLY_PROJECTS`).

Every stage that serves the build starts a fresh `pnpm start` on a free port, waits until the process it started answers, runs, and stops it and every process left in its group, escalating to `SIGKILL` for one that ignores `SIGTERM`, also when the stage fails and on `SIGINT`, `SIGTERM` or `SIGHUP`. Each CI job has a fresh server too, so in-memory state never carries from one stage to the next. A stage that serves refuses a `.next` that was not built from the current tree: the build stage writes a stamp after the build that records the commit, the tracked edits and a hash of every untracked file, so editing a file after the build, or resuming with `--from` on an older build, fails the stage instead of verifying old code.

| Flag | Effect |
| --- | --- |
| `--base <ref>` | Start of the commit range for commitlint. Default `origin/main`; an unknown ref exits 2 before any stage runs. |
| `--from <stage>` | Resumes at a stage. The stages before it are reported not-run. |
| `--only <stages>` | Runs only the named stages (comma separated); the others are reported not-run. `--only` and `--linux` each exit 2 when given twice. It is how a Linux stage is reached after one `build`: `--linux=gate --only build,linux-e2e-webkit-desktop`. |
| `--keep-going` | Continues after a failed stage. |
| `--linux[=scope]` | Adds the Linux e2e stages. `gate` runs `LINUX_GATE_SPECS` and `LINUX_GATE_COMPONENT_SPECS`; `changed` (a bare `--linux`) adds the specs Playwright's `--only-changed` reports since the merge base, with the visual and accessibility specs dropped (a listing that times out, exits non-zero, prints nothing readable or reports a Playwright error fails the stage and names the cause; an empty listing adds no spec, and the run prints how many it added); `all` runs every spec of each of the eight matrix projects as CI does, three more stages than the other scopes; naming one of those three with `--from` or `--only` under another scope exits 2. Off by default; without it the table lists `linux e2e` not-run. |
| `--list` | Prints the stages with their commands and the declared not-run checks. Runs nothing and verifies nothing. |

Exit codes: 0 every stage passed; 1 a stage failed; 2 bad arguments or an unknown base; 3 nothing failed but a stage did not run (a missing `gitleaks` or `semgrep` binary, a Semgrep install whose version differs from the `ci.yml` pin, or the stages before `--from`).

The stage list is the exported `STAGES` in `scripts/ci/ci-full-stages.ts`. Checks that spend model credits (`ask:eval`, the `ai-eval.yml` workflow) and jobs that need GitHub (`ci-gate`, `dependency-review`, `coverage-comment`, `attest-build`) are listed in `NOT_RUN` with a reason and appear in the table as not-run, never as passed. So is the Semgrep scan itself, which is report-only in CI; `pnpm lint:semgrep` runs it on request. The Semgrep self-test and false-positive baseline block `ci-gate`, so they run as stages, but only when the installed `semgrep` is the version `ci.yml` pins: otherwise each is reported not-run with the installed and the pinned version.

Playwright stages run with `CI=true` (retries, `failOnFlakyTests` and `forbidOnly` as in CI) and `--workers=2`, against `E2E_BASE_URL` set to the served port, with the webkit projects as one run each instead of two shards. The design-system components spec, which CI ignores because it has macOS baselines only, runs in its own stage without `CI`, even when the shell exports it. Lighthouse runs from a copy of `lighthouserc.json` and `lighthouserc.mobile.json` whose urls point at the served port and whose upload target is the work directory, so nothing goes to public storage; the files in the repository are unchanged.

A Linux stage (`--linux`) is one `docker run` of `mcr.microsoft.com/playwright:v<version>-noble`, the version read from the `@playwright/test` entry of `pnpm-lock.yaml`, with no `--platform`: an arm64 host runs the arm64 image natively, and an amd64 image under emulation is not used. The container gets `--rm --init --ipc=host --cpus=2`, the repository mounted read-only at `/work`, a `node_modules` volume keyed by the lockfile hash (older ones are pruned), a `ci-full-pnpm-store` volume for the pnpm store and the pinned pnpm, an anonymous volume over `.next`, and `<work-dir>/linux-results/<stage>` as the Playwright output directory. Its environment is explicit: `CI=true`, the workflow `env:` and `E2E_BASE_URL=http://localhost:<port>`. A small node forwarder in the container relays `localhost:<port>` to `host.docker.internal:<port>`, because `http://localhost` is a secure context and the host alias is not. The container installs with `pnpm install --frozen-lockfile --ignore-scripts` and runs `pnpm playwright test --project=<project> --workers=2 <specs>` against the host's production server. A missing Docker binary, a stopped daemon, a failed image pull or a pull that outlives `DOCKER_PULL_TIMEOUT_MS` (20 minutes; its progress streams to stderr) reports the stage not-run (exit 3), the last with a message saying the pull timed out; a red spec fails the stage (exit 1). The runner removes the container when the stage ends, times out or the run is interrupted, and sweeps containers by the `ci-full.run` label at exit. The visual specs never run in the container: their baselines are macOS and Argos.

Each stage also runs with the workflow-level `env:` of `ci.yml` merged with the `env:` of the jobs the stage mirrors (the job wins), and with `CI=true`, so behaviour that reads a workflow variable (`APT_CACHE_DIR`, `GITLEAKS_VERSION`) behaves as in CI. A value that contains a `${{ ... }}` expression, every `secrets.` reference included, cannot be reproduced and is not passed; the run logs it as not-reproduced for the stage and `--list` prints it. `scripts/__tests__/ci-full-workflow-env.test.ts` holds this.

The stages and their children get the environment allowlist `ALLOWED_ENV_NAMES` and `ALLOWED_ENV_PREFIXES` in `scripts/ci/ci-full-run.ts` (read it there; it includes `CI`) plus the stage's own env, so a secret exported in the shell cannot reach them. The docker command alone also gets `DOCKER_HOST`, `DOCKER_CONTEXT` and `DOCKER_CONFIG`, so the client reaches its daemon; a build or test command gets no `DOCKER_` variable, and no command gets a registry password. A stage can also name variables to remove from the inherited set: the design-system stage removes `CI` whatever the shell exports. Every key named in a `.env*.local` file (names only, never values) is blanked for them, so the app cannot reach real Redis or Resend.

`scripts/__tests__/ci-full-stages.test.ts` fails when `ci.yml` gains a job that has neither a stage nor a `NOT_RUN` entry, when a `run` step of a mirrored job has no stage, no place in the `ci:local` chain and no named exception, when a Playwright project of the matrix is not run, and when a build or server env differs from the workflow's. `scripts/__tests__/ci-verify-parity.test.ts` fails when a `quality-fast` step is neither in the chain nor in the named CI-only list.

## Testing

```mermaid
flowchart LR
    unit["Vitest (dom project on jsdom, node project for the rest)<br/>the unit test directory + co-located *.test.tsx<br/>behavioral, 80/70/80/80 coverage floor"] --> ci
    a11y["axe-core<br/>tests/a11y/axe.spec.ts (WCAG 2.2 AA tags)"] --> ci
    e2e["Playwright e2e<br/>tests/e2e/** (CI: 8 projects, 10 jobs)"] --> ci
    visual["Visual regression<br/>tests/visual/visual.spec.ts via Argos"] --> ci
    mut["Stryker mutation (weekly, outside the merge path, red below the break floor; kill canary in CI)"] -. trend .-> ci
    ci["CI gates"]
```

- **Unit (Vitest):** behavioral assertions only; `pnpm check:test-integrity` bans `readFileSync`-style source-grep tests. Run `pnpm test` / `pnpm test:coverage` / `pnpm test:watch`.
- **Redis (Vitest project `redis`):** `*.redis.test.ts` files run only through `pnpm test:redis`, never in `pnpm test`. They need a disposable Redis 7 on this machine: `docker run -d --rm -p 6379:6379 redis:7-alpine`, then `REDIS_TEST_URL=redis://127.0.0.1:6379 pnpm test:redis`. Without the variable the run fails with a blocker message, and a URL that is not loopback is refused because the project flushes the database.
  For effect-driven focus, await the focus assertion with `waitFor`; finding the element only establishes that it rendered.
- **a11y (axe-core):** `tests/a11y/axe.spec.ts` is a zero-violation gate over every design-system route, `/links`, `/links/en`, the four reading views and the home in both languages (design-system routes and reading views are also scanned at 390px, and so is the home), the open section drawer at 390px, the contact form error state (desktop and 390px), the open timezone combobox and the offline notice. A separate rule run checks WCAG 2.5.3 label-in-name on `/`, `/pt`, `/cv`, `/pt/cv`, `/summary` and `/links`. Every scan includes `wcag22aa`; page scans retain `wcag2a`, `wcag2aa` and `wcag21aa`, while contact errors retain `wcag2a` and `wcag2aa`. CI runs it in the `performance-mobile` job (`pnpm playwright test tests/a11y`), where only the `chromium` project matches it.
- **e2e (Playwright):** `playwright.config.ts` defines eight projects and CI runs every one in the `e2e-functional` matrix. webkit-desktop and webkit-mobile run as two shards each (`--shard=1/2` and `2/2`), since the full WebKit suite outgrew the 25-minute job limit; the other six run whole. `__tests__/ci/e2e-matrix-coverage.test.ts` fails if a project or a shard is left out. The suite runs against `http://localhost:3000` unless `E2E_BASE_URL` points it at another server.

  | Project | Device | Specs it runs |
  | --- | --- | --- |
  | `chromium` | Desktop Chrome, 1280x720 | every spec under `tests/` (a11y, e2e, visual); CI ignores `design-system-components.spec.ts` |
  | `chromium-mobile` | iPhone SE profile on Chromium | tests tagged `@cross-browser`, plus the `@mobile-visual` tests of `tests/visual/visual.spec.ts` |
  | `webkit-desktop` | Desktop Safari, 1280x720 | tests tagged `@cross-browser` |
  | `webkit-mobile` | iPhone 14 | tests tagged `@cross-browser` |
  | `chromium-components`, `chromium-mobile-components`, `webkit-desktop-components`, `webkit-mobile-components` | the same four devices | co-located `*.e2e.ts` specs under `components/`, `design-system/components/` and `app/` (these projects set `testDir: '.'`) |

  The `e2e-functional` job runs `tests/e2e/` for the four page projects and the whole project for the four `-components` projects. The three non-desktop-Chromium page projects select tests with a Playwright `grep` on the tag, never by spec file name. A spec that needs a second browser engine or a phone viewport tags its top-level `test` and `test.describe` calls with `{ tag: '@cross-browser' }`; every other spec under `tests/e2e/` runs on `chromium` alone. `__tests__/ci/e2e-matrix-coverage.test.ts` lists the tests per project and fails on a name-based selector or on a spec that carries the tag on only some of its tests. The config sets `fullyParallel: false`, `forbidOnly` in CI, two workers in CI and one locally, `maxDiffPixelRatio: 0.01` for screenshot comparisons, and adds the Argos reporter when `ARGOS_TOKEN` is set.
  **Browser install.** `e2e-functional` and `e2e-visual-chromium` run in the Playwright image (`container:` in `ci.yml`, `mcr.microsoft.com/playwright:v<Playwright version>-noble`, options `--ipc=host --init`). The image ships Chromium, WebKit, Firefox and every system package they need, so these two jobs run no `apt-get`, no browser install and no browser or apt cache, and a slow Ubuntu mirror cannot stall them (run 44723101461 timed out in a cold WebKit apt download at about 70 kB/s). The tag is the `@playwright/test` version the lockfile resolves, the same image `pnpm ci:full --linux` runs; `__tests__/meta/ci-browser-install.test.ts` fails when the tag and the lockfile disagree, so a Playwright bump moves both in one change. `scripts/ci/ci-workflow.ts` reads the `container` key (image and options) so `pnpm ci:full` still parses the workflow; its native stages run on the host and ignore it. The performance legs stay on the runner: Lighthouse launches the system Google Chrome the hosted image carries, the image holds only Playwright's own Chromium, and the 0.95 score and 1800 ms LCP thresholds were set against the runner's Chrome, so moving them would change what the gate measures. `performance-mobile`, the leg that runs the axe scan, installs Chromium for it with `node scripts/ci/install-playwright-browsers.ts chromium` (three attempts, apt retries and a dpkg lock wait). Two caches sit before it: browser binaries (`~/.cache/ms-playwright`, key `playwright-<os>-<Playwright version>-chromium`, no restore key) and the apt state (`APT_CACHE_DIR`, `/var/cache/ci-apt`). The apt key is `apt-<os>-chromium-<Playwright version>-<ImageVersion>`, with the image last, and its two restore keys cut it before the image, so a new runner image starts from the previous image's `.deb` files; apt checks each file against fresh lists, so a stale one is downloaded again. The Chromium package set is about 32 MB, so a cold start is short; the install step's `timeout-minutes: 12` keeps a stalled download from using the rest of the job budget. The script writes `Dir::Cache::Archives` and `Dir::State::Lists` into `/etc/apt/apt.conf.d/99ci-mirror-resilience`, runs `apt-get autoclean` as root after a green install and then hands the directory back to the runner user so the cache action can save it. The cache saves only after a green job. `__tests__/ci/ci-playwright-apt-cache.test.ts`, `__tests__/ci/ci-playwright-apt-restore.test.ts`, `scripts/__tests__/install-playwright-browsers-apt-cache.test.ts` and `scripts/__tests__/install-playwright-browsers-apt-prune.test.ts` hold this.
  CI retries a failing test twice so a failure leaves a trace, and `failOnFlakyTests` fails the run when a test passed only on a retry, so a flake is fixed rather than hidden. Every spec takes `test` from `tests/e2e/_helpers/test.ts`, whose `page.goto` recovers the one WebKit navigation stall Playwright cannot see. That stall is a first navigation from `about:blank` that WebKit cancels in the process swap `Cross-Origin-Opener-Policy` causes. On WebKit, a goto still on `about:blank` 5 seconds in, with its document request started and unanswered, navigates once more and records a `webkit-coop-navigation-stall` annotation, once per test. The second attempt extends an explicit goto timeout by the window, and a second first byte slower than the window fails the test. Pages of other browsers keep the original `goto`. `tests/e2e/_helpers/stall-recovery-reporter.ts` prints every recovery and fails the run when 2 or more tests needed a recovery (`DECISIONS.md` 2026-11-23; `__tests__/meta/e2e-navigation-guard.test.ts` fails a spec that bypasses it; `scripts/e2e/webkit-stall-probe.sh` is the probe that detects the upstream fix). A spec that reads streamed content navigates with `gotoSettled` (`tests/e2e/_helpers/streamed.ts`), which returns at `domcontentloaded`, waits until no Suspense boundary is pending and until every self-hosted font face has loaded (next/font's `local()` fallback faces are not waited on), so a subresource that never answers cannot hold it. Its `page.goto` has a 12 second timeout of its own, and a timeout fails with the paths and resource types of the requests started and not finished, the Playwright timeout as the cause (`tests/e2e/goto-settled-stall.spec.ts`), so a stall names what it waited on instead of ending as a 30 second test timeout. Hydration is not implied at `domcontentloaded`, so a spec that interacts with a client island navigates with `gotoHydrated` (`tests/e2e/_helpers/hydration.ts`), which adds a wait on that control's hydration (`tests/e2e/streamed-settle.spec.ts`). Playwright records a trace on the first retry (`on-first-retry`), uploaded from `test-results/` with the failed job, beside the preview server log of that job; `__tests__/ci/playwright-flaky-policy.test.ts` holds the policy.
  `tests/e2e/aria-structure.spec.ts` (chromium only) holds the page outline: `toMatchAriaSnapshot` against `tests/e2e/aria-structure.spec.ts-snapshots/*.aria.yml` for `/`, `/cv`, `/links` and `/design-system`. Each template lists landmarks and heading levels with `children: contain` and regex names, so copy and growing lists do not break it; a missing, extra-level or reordered landmark or section heading does. Aria snapshot paths carry no platform or project suffix, so macOS and Linux share one file, and a second test asserts exactly one `h1` per page because `contain` cannot see an extra heading.
  Reading views, error states, no-JavaScript recovery and mobile reflow run in all four page-browser projects.
- **Visual regression:** `tests/visual/visual.spec.ts` captures the hero above the fold (desktop only), the contact section, the shell idle and mid-stream, the hottest-takes section and the footer, plus the route pages `/cv`, `/summary`, `/links/en` and the `/pt` hero, on `chromium` and `chromium-mobile`. Baselines live in `tests/visual/visual.spec.ts-snapshots/` with a `darwin` and a `linux` file per capture, and `argosScreenshot` sends each section capture (not the four route pages) to Argos through the `captureForArgos` helper, which applies the baseline's volatile mask, CSS pixel scale and decorative-canvas stylesheet, so the cloud image and the repository image show the same page. On a pull request the job first waits, up to 20 minutes, for the visual jobs of the `main` run at the merge base to finish (`scripts/ci/wait-argos-reference.ts`): Argos compares a build against the build of the merge base, and a build uploaded before that one exists is compared against an older `main` build instead. `tests/e2e/design-system-components.spec.ts` keeps its own darwin-only baselines, and CI ignores it. A color, layout or typography change requires regenerated baselines (see the `visual-baseline-regen` skill); the `update_visual_baselines` input of the manual `ci.yml` run regenerates the Linux ones as an artifact.
- **AI eval (`pnpm ask:eval`):** calibration → corpus → gate for `/api/ask` (doc 02). On request in CI, once per LLM content: the `AI Eval` check in `ai-eval.yml` runs it for an open pull request that carries the `ai-eval` label and whose diff touches the LLM path; the weekly `ask-eval.yml` workflow runs it on `main`.

## CI/CD

`detect-changes` (`scripts/ci/detect-changes.ts`, with the path lists in `scripts/ci/detect-changes-paths.ts`) emits four booleans. On any event other than a pull request all four are true. On a pull request each is true when the diff touches its path list, and:

- `ai` is also true when the `ai` package major or any AI dependency version in `pnpm-lock.yaml` changed.
- `ui` is also true when the `browserslist` or `pnpm` section of `package.json` changed, and it excludes `lib/eval/**` and `lib/env.test.ts`.
- Changes under `tests/visual/` or `tests/e2e/` set both `app` and `ui`, so baseline-only and e2e-only PRs run the functional and visual jobs.
- A change to `.github/actions/setup/`, which every expensive job runs, sets both `app` and `ui`.
- `contact` covers the contact outbox: `lib/contact/`, the contact routes, `tests/redis/`, `vitest.redis.config.ts`, `ci.yml`, the setup action, `package.json`, the lockfile and the import closure of the Redis tests and their config.

`.github/workflows/ci.yml` (the authoritative gate). A `detect-changes` job emits `app`, `ai`, `ui` and `contact` booleans so `performance` (with its two legs), `e2e-functional`, `e2e-visual-chromium` and `contact-redis` skip on a PR that touches none of their paths, a docs-only PR included (GitHub treats skipped required checks as satisfied). `quality-fast`, `typecheck`, `test` and `build` always run, so a docs-only PR still builds and still passes the bundle, route-JS, critical-bytes and flight payload gates. Matrix jobs skipped at job level report ONE unsuffixed check, so matrix-named required contexts (`e2e-functional (chromium)` etc.) hang forever on path-skipped PRs; required checks therefore point at always-reporting contexts and the conditional jobs are enforced through the `ci-gate` fan-in below.

The CI graph is shown in four small views: the trigger and the always-on jobs, the build chain, the path-gated jobs and the `ci-gate` fan-in.

The trigger fans out to change detection and to the always-on jobs:

```mermaid
flowchart TD
    pr["PR / push main / workflow_dispatch"] --> dc["detect-changes (app?, ai?, ui?, contact?)"]
    pr --> qf["quality-fast: Biome, branch/commit lint, content, naming, pinning, vetting, harness, component docs, doc-drift, decisions index, no dashes, section order, path filters, test integrity, contrast, CSS tokens"]
    pr --> tc["typecheck"]
    pr --> t["unit x3 shards (audit and Stryker canary on shard 1, Vitest)"]
    pr --> dr["dependency-review (PR)"]
    pr --> sg["semgrep: fixture self-test, false-positive baseline, report-only scan"]
    pr --> gl["gitleaks: fixture self-test, history scan"]
```

Build chain: three always-on jobs feed the build, which feeds the attestation. The unit suite runs as three shards, `unit-coverage` merges them and checks the coverage thresholds, and the coverage comment reads `unit-coverage`.

```mermaid
flowchart LR
    qf["quality-fast"] --> b["build"]
    tc["typecheck"] --> b
    t["unit (3 shards)"] --> b
    b --> at["attest-build"]
    t --> uc["unit-coverage"]
    uc --> cc["coverage-comment"]
    uc --> tg["test (required check)"]
    t --> tg
```

Path-gated jobs:

| Job | Waits on | Runs when |
| --- | --- | --- |
| `performance-desktop` | `build`, `detect-changes` | `app` is true on a pull request |
| `performance-mobile` | `build`, `detect-changes` | `app` is true on a pull request |
| `performance` | `detect-changes`, `performance-desktop`, `performance-mobile` | `app` is true on a pull request, and every time its legs ran |
| `e2e-functional` | `build`, `detect-changes` | `app` is true on a pull request |
| `e2e-visual-chromium` | `build`, `detect-changes` | `ui` is true |
| `contact-redis` | `detect-changes` | `contact` is true on a pull request |

- `build` also runs the global bundle, route-JS, critical-path bytes and flight payload gates.
- `detect-changes` still emits `ai`; since the paid eval moved to `ai-eval.yml`, that workflow runs the script itself and no `ci.yml` job reads the output.

The fan-in: every job above, plus the always-on `gitleaks` and `semgrep`, reports into `ci-gate`.

```mermaid
flowchart LR
    always["Always-run jobs"] -->|must succeed| gate["ci-gate"]
    cond["Conditional jobs"] -->|succeed when the run requires them, else succeed or skip| gate
```

| Group | Jobs |
| --- | --- |
| Always-run | `detect-changes`, `quality-fast`, `typecheck`, `unit`, `test`, `unit-coverage`, `build`, `semgrep`, `gitleaks` |
| Conditional | `dependency-review`, `coverage-comment`, `attest-build`, `performance`, `performance-desktop`, `performance-mobile`, `e2e-functional`, `e2e-visual-chromium`, `contact-redis` |

The table below carries the full description of each job.

| Job | Runs when | What it does |
| --- | --- | --- |
| `quality-fast` | always | branch-name lint, commit-message lint (PR), `biome ci --error-on-warnings`, `validate-content`, client-naming, shell-dom-writes, css-ownership, dependency-pinning, dependency-vetting, harness-size, component-docs, doc-drift, decisions-index, no-dashes, section-order, detect-changes-paths, test-integrity, contrast, CSS-token gates |
| `typecheck` | always | `pnpm typecheck` with a cached `tsconfig.tsbuildinfo` |
| `unit` | always, three shards named `unit (1)` to `unit (3)` | `pnpm audit --audit-level=moderate` (always on a push, only when `pnpm-lock.yaml` changed on a PR), the Stryker kill canary (always on a push; on a PR only when the mutation runner files, the canary target `lib/links/relative-time.ts`, its test or the Vitest global setup changed; it passes only when an assertion Killed a mutant of the target, so a Timeout or a kill in another file fails it, and a missing or corrupted report is an infra failure), then `pnpm test:coverage` for one third of the test files (`UNIT_SHARD` is `<matrix shard>/<job total>`; the audit and the canary run on shard 1 only) and a blob artifact of that third |
| `test` | always | the required status check name: succeeds only when every `unit` shard and `unit-coverage` succeeded; runs no repository code |
| `unit-coverage` | after `unit` | downloads the three blobs and runs `pnpm test:merge`, which replays every test result and applies the 80/70/80/80 coverage thresholds to the merged coverage, then uploads the coverage artifact |
| `dependency-review` | PR | blocks high-severity advisories and `GPL-3.0`, `AGPL-3.0` and `GPL-2.0` licenses |
| `coverage-comment` | same-repository PR, after `unit-coverage` | posts the coverage report from the artifact; runs no repository code |
| `build` | after `quality-fast`, `typecheck` and `unit` | `pnpm build` with the build-only secrets, a fixed deploy salt and the links feed fixture, the global bundle gate (`--max-client-kb=220`), the per-route JS gate, the critical-path bytes gate, the flight payload gate, then uploads `.next/` |
| `attest-build` | `main` | build provenance attestation for the uploaded `.next/`; runs no repository code |
| `performance-desktop` | push, or PR with `app` | preview server, then `pnpm lhci`; its LHCI statuses carry the `lhci-desktop` context |
| `performance-mobile` | push, or PR with `app` | Chromium install, preview server, `pnpm lhci:mobile` (`lhci-mobile` context), then the axe scan |
| `performance` | push, or PR with `app` | aggregator: fails unless both legs succeeded, and runs no repository code. It keeps the `performance` identifier, so a status or doc that names it still resolves |
| `e2e-functional` | push, or PR with `app` | the eight-project matrix, WebKit in two shards, described under Testing |
| `e2e-visual-chromium` | push, or PR with `ui` | `tests/visual/visual.spec.ts` on `chromium` and `chromium-mobile`; the manual run with `update_visual_baselines` regenerates and uploads baselines instead |
| `contact-redis` | push, or PR with `contact` | starts a `redis:7-alpine` service and runs `pnpm test:redis`, which drives the contact outbox Lua through the real Upstash client against it |
| `semgrep` | always | fixture self-test and the false-positive baseline block; the findings scan is report-only and uploads SARIF |
| `gitleaks` | always | checksum-verified pinned binary, fixture self-test, history scan |
| `ci-gate` | always | fan-in over every job above |

`ci-gate` runs with `if: always()`, includes gitleaks, semgrep and all build/test jobs above, and is the terminal required status check. A conditional job must succeed whenever its own `Runs when` column holds for the run (an `app`, `ui` or `contact` flag on a pull request, the event, a same-repository pull request, `main`), and may be skipped only otherwise. On a pull request an `app`, `ui` or `contact` output other than the literal `true` or `false` blocks, as do a job missing from `needs`, a `needs` entry with no policy and an event the policy does not model. `__tests__/ci/ci-gate-job.test.ts` asserts its `needs` list equals the full job set minus the self-reporting jobs, so adding a conditional job without fanning it in fails `pnpm test`; `__tests__/ci/ci-gate-policy.test.ts` runs the real step per event and evaluates every job's `if:` against the same scenarios, so a condition changed on one side only fails it.

Other workflows (none is in `ci-gate`):

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `codeql.yml` | push and PR to `main`, Mondays 03:00 UTC, manual | CodeQL analysis of JavaScript and TypeScript with `.github/codeql/codeql-config.yml` |
| `mutation.yml` | Sundays 04:00 UTC, manual | Stryker mutation run; fails when the runner produced no report, cannot kill a mutant or scores under the `thresholds.break` floor in `stryker.config.mjs`, judged by `scripts/gates/check-mutation-kills.ts`; the score goes to the job summary |
| `ai-eval.yml` | pull request opened, synchronize, reopened, labeled, edited | One job, `AI Eval`, with no job-level `if`; the owner makes it a required status check, because GitHub reports a job skipped by its `if` as a success. It passes with a logged reason for a fork, a pull request that is not open or lacks the `ai-eval` label (both read live through the API, `pull-requests: read`), and a diff that does not touch the LLM path (`detect-changes`). Otherwise it hashes the head commit's LLM content (`scripts/ci/ai-eval-hash.ts`, test files left out, so a test-only edit keeps the hash) and reads the markers of the pull request ref through the cache API (`actions: read`). Adding the label always runs `pnpm ask:eval` and reports that run. Any other event runs it when the hash has no run, passes without paying when the last run of the hash passed, and fails without paying with `LLM content <hash> last failed; push a fix or re-add the label to rerun` when it failed. Each run saves `ai-eval-ran-<hash>-<run>-<attempt>` and confirms it before paying, and `ai-eval-pass-<hash>-<run>-<attempt>` after a pass. An event Dependabot triggered (`github.actor`, never the pull request author; its run cannot read the secret, and a person's push or label on a Dependabot pull request is evaluated) reads the same markers and never pays: it fails when the last run of the hash failed and passes otherwise. Every API read fails closed, a Dependabot token that cannot list the caches included. It never publishes to Redis and never removes the label |
| `ask-eval.yml` | Mondays 05:00 UTC, manual | `pnpm ask:eval`, so `ask:eval:latest` stays fresh for the Measured section. On `main` only, it sets `EVAL_PUBLISH=1` and maps the `EVAL_PUBLISH_REDIS_REST_URL` and `EVAL_PUBLISH_REDIS_REST_TOKEN` secrets (a Redis ACL user that can only `SET` `ask:eval:latest`) onto `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. A first step fails the run when either is empty, and the script exits 1 when the credentials are missing, the URL is not an http(s) address or the Redis write fails. A dispatch from another branch grades without publishing. A step after the eval records, as the job output `publish_attempted`, that the eval ran on `main` with publishing on, whatever its result: the script publishes before it grades, so a gate failure still leaves a published result. The second job `revalidate-home` (`needs: ask-eval`, `if: !cancelled()`, the eval job not skipped and the output `true`, not `success()`) then posts `POST /api/measured-revalidate?target=ask` with the `CRON_SECRET` bearer so the home shows the new metrics at once, also after a gate failure. That job has no checkout, no install and no third-party action, a read-only token, and is the only one that holds `CRON_SECRET`; without the secret it prints a notice and skips, and a failed call is a warning, never a failed eval |
| `measured-refresh.yml` | manual only (`target`: `psi`, `ask` or `all`, default `psi`) | Refreshes the Measured data of the static home now, besides the daily cron. It calls `https://www.erikunha.dev` with `Authorization: Bearer ${{ secrets.CRON_SECRET }}`: `psi` runs `GET /api/psi-refresh`, `ask` runs `POST /api/measured-revalidate?target=ask`, `all` runs both. It fails the job on a non-2xx and fails closed with a clear error when the `CRON_SECRET` secret is missing. Read-only token, 5 minute timeout, no third-party action |
| `tool-pins.yml` | Mondays 05:00 UTC, manual | `scripts/gates/check-tool-pins.ts` fails when the pinned gitleaks or semgrep version is behind upstream; a nudge, not a merge stop |
| `rollback-rehearsal.yml` | Mondays 06:00 UTC, manual | weekly rollback rehearsal, below |
| `lockfile-resolution-probe.yml` | Mondays 08:00 UTC, manual | resolves every dependency range without a lockfile and keeps one open issue while `ERR_PNPM_NO_MATURE_MATCHING_VERSION` blocks it |
| `high-risk-label.yml` | PR opened, synchronized, reopened | review-focus label, below |
| `smoke.yml` | a successful `Production` deployment status | post-deploy checks: artifact `/api/healthz`, canonical `/api/healthz`, canonical `/api/status` freshness, 7 security headers, apex to www, `/api/ask` and `/api/contact` liveness; emails an alert through Resend on a healthz 503 or a stale status. The `indexnow` job runs after a green smoke job: `scripts/ci/indexnow-ping.ts` checks the public key file, reads the live sitemap and POSTs the URLs whose `lastmod` is within 7 days to `https://api.indexnow.org/indexnow`. It uses no secret, targets only `www.erikunha.dev`, logs a warning on any failure and never fails the run |
| `claude-review.yml` | a `/claude-review` PR comment from an owner, member or collaborator | pull-request review, never a merge requirement |
| `claude.yml` | an `@claude` comment from an owner, member or collaborator | read-only assistant |

**Dependabot:** `.github/dependabot.yml` waits 7 days (`cooldown.default-days`, the same window as `minimumReleaseAge` in `pnpm-workspace.yaml`) before opening a version update and splits npm and Actions updates into three groups: `security` (security updates), `majors` and `rest` (minor and patch). The npm ecosystem also has two peer-locked groups listed first, `ai-sdk` (`ai` and `@ai-sdk/*`) and `vitest` (`vitest` and `@vitest/*`), so each family moves in one PR. npm updates ignore `zod` major and minor bumps and `typescript` major bumps, the two holds in `AGENTS.md`. `__tests__/ci/dependabot-config.test.ts` fails a cooldown shorter than the pnpm window. Both ecosystems set `open-pull-requests-limit: 0`, so Dependabot opens no version update pull requests and no bot authors a commit on `main`; the owner bumps with `pnpm up --latest`.

**Token permissions:** every workflow sets a top-level `permissions` block of `contents: read` (`{}` for `smoke.yml`), and each job lists only the extra scopes it uses. `attest-build` takes `id-token: write` + `attestations: write` for provenance, and `coverage-comment` takes `pull-requests: write`. Both run in jobs that only download an artifact and run no repository command (`__tests__/ci/ci-privilege-split.test.ts` fails a job that holds one of those scopes and runs a command). `semgrep` takes `security-events: write` to upload SARIF. `claude-review` takes `pull-requests: write` + `issues: read` + `checks: read` + `statuses: read` + `id-token: write` + `actions: read`. `__tests__/ci/workflow-permissions.test.ts` fails a workflow with no top-level block or a broader one (OpenSSF Scorecard Token-Permissions).

**Lighthouse budgets (LHCI, hard gates in the `performance-desktop` and `performance-mobile` jobs):** desktop perf ≥95 / a11y =100 / BP ≥95 / SEO =100, LCP ≤1800ms, CLS ≤0.05, TBT ≤200ms, interactive ≤2500ms; mobile perf ≥90, LCP ≤3500ms, TBT ≤400ms, interactive ≤4500ms. `__tests__/lighthouse-budgets.test.ts` fails when an assertion is lowered, warned or turned off. `pnpm gates:runtime` (`scripts/ci/gates-runtime.ts`) is the local subset: it builds (or reuses `.next/` with `--skip-build`), starts a server on `PORT` or a free port, runs LHCI on the home URL only and treats it as advisory, then runs `tests/a11y` and the `cross-cutting` and `observability-smoke` specs on `chromium` as blocking gates, all within a 300 second limit. Never disable a gate to merge - fix the property (doc 08).

Both desktop and mobile collect `/`, `/pt`, `/cv`, `/summary`, `/links`, `/links/en` and every design-system route listed in their configs. Run `pnpm lhci` and `pnpm lhci:mobile` against a production server.

### High-risk label

`high-risk-label.yml` runs on `pull_request` (opened, synchronize, reopened). It lists the PR's changed files through the API, passes them to `scripts/ci/high-risk-paths.ts`, and adds the `high-risk` label when any file is on the list, or removes it once none is. A renamed file counts under both its old and new name. The label sends review attention to the surfaces with the widest blast radius: `app/api/`, `lib/server/`, `lib/rate-limit.ts`, `lib/redis.ts`, `lib/env.ts` and the other secret and env handling, `.github/workflows/`, `next.config.ts` and `vercel.json` (security headers), the dependency manifests (`package.json`, `pnpm-lock.yaml`), and the ask prompt and its guards (`lib/ask/`). The full list is `HIGH_RISK_PREFIXES` and `HIGH_RISK_FILES` in `scripts/ci/high-risk-paths.ts`. It limits no PR size and blocks no merge, and it is not in `ci-gate`.

The job holds `pull-requests: write` and nothing else beyond `contents: read`; it runs no install, push or deploy, and every value it reads from the event goes through `env`. A fork PR and a Dependabot run get a read-only token, so the job skips them with a notice instead of failing. The label is created on first use when the token allows it; if it does not, the owner creates it once with `gh label create high-risk --color B60205`. `scripts/__tests__/high-risk-paths.test.ts` holds the list (every entry must exist on disk, so a rename cannot drop a surface silently) and `__tests__/ci/high-risk-label-workflow.test.ts` holds the trigger, the token scope and the pinned actions.

### Weekly rollback rehearsal

`rollback-rehearsal.yml` runs Mondays 06:00 UTC and on manual dispatch. It proves the slow rollback path (`git revert HEAD`) still produces a tree that installs, typechecks, passes its tests and builds. It is read-only toward production: it never pushes, never calls Vercel and holds no Vercel token. The fast path (`vercel promote`) is a platform action and is not rehearsed here.

```mermaid
flowchart LR
    main["checkout main<br/>full history"] --> rev["git revert the latest commit<br/>local only, never pushed<br/>-m 1 when it is a merge"]
    rev --> inst["pnpm install --frozen-lockfile"]
    inst --> tc["pnpm typecheck"]
    tc --> tst["pnpm test"]
    tst --> bld["pnpm build<br/>same fixed env as ci.yml"]
    rev -. conflict .-> fail
    inst -. failure .-> fail
    tc -. failure .-> fail
    tst -. failure .-> fail
    bld -. failure .-> fail
    fail["report job<br/>open or comment on the issue<br/>Rollback rehearsal failed"]
```

A revert conflict or any failed step fails the `rehearse` job. The `report` job then opens one issue titled "Rollback rehearsal failed", or comments on the open one. Only that job holds `issues: write`. `__tests__/rollback-rehearsal-workflow.test.ts` fails if the triggers widen, the top-level token exceeds `contents: read`, a step pushes or touches Vercel, an action is not pinned to a SHA, or the revert, install, typecheck, test and build steps leave that order.

## The PR lifecycle

```
commit (scope blocks) -> (read the diff before opening the PR)
  -> pnpm ci:local + gates:runtime -> gh pr create (fill the template)
  -> review the pull request (answer every finding, rebase before each push)
  -> merge once CI is green and the base is contained
```

Large features use an **integration branch + sub-PRs** (`feat/<feature>` ← `feat/<feature>-<part>`) to group independently reviewable changes. See `AGENTS.md` "Git and pull requests".

## Releases & deployment

- **Platform:** Vercel (Fluid Compute, Node runtime) end-to-end. Push to `main` (via PR) deploys.
- **Cron:** `vercel.json` runs `/api/psi-refresh` at `0 3 * * *`, `/api/contact-retry` at `0 4 * * *` and `0 16 * * *`, and `/api/error-digest` at `0 5 * * *`.
- **Post-deploy:** `smoke.yml` verifies the production deployment (healthz, status freshness, headers, liveness) and emails on a healthz 503 or a stale status; its `indexnow` job then tells IndexNow which sitemap URLs changed (never fails the run).
- **Emergency rollback:** fast = `vercel promote <previous-url>` (30s, no code); slow = `git revert HEAD && git push --no-verify` (the `--no-verify` is the documented escape hatch for the main-push guard). Verify with `curl -sL https://www.erikunha.dev/api/healthz | jq .sha`.
- **Rollback rehearsal:** `rollback-rehearsal.yml` proves the slow path still works. See "Weekly rollback rehearsal" under CI/CD.

## Refresh the Measured data now

The home is static and serves the Measured data from cache (`DECISIONS.md` 2026-12-11), so a Redis write alone does not change the page. The daily cron (`/api/psi-refresh` at 03:00 UTC) refreshes Lighthouse/PSI. To refresh at any moment:

```bash
gh workflow run measured-refresh.yml -f target=all   # psi + ask metrics
gh workflow run measured-refresh.yml -f target=psi   # run Lighthouse/PSI, write Redis, show it now
gh workflow run measured-refresh.yml -f target=ask   # show the ask-eval metrics a finished eval published
gh run watch                                         # follow the run
```

- `psi` runs `GET /api/psi-refresh`, which fetches both strategies, writes Upstash Redis and expires the `measured:psi-scores` tag with the `max` profile (stale-while-revalidate, so no visit waits).
- `ask` runs `POST /api/measured-revalidate?target=ask`, which only expires the `measured:ask-eval` tag. It reads and writes no Redis: the eval already wrote `ask:eval:latest`. `ask-eval.yml` makes this call itself, from its `revalidate-home` job, after it publishes on `main`, so run `ask` by hand only for an eval published some other way.
- `all` runs `psi-refresh`, then `POST /api/measured-revalidate?target=all`, and fails the job when either call fails.
- One owner step: add a repository secret `CRON_SECRET` equal to the value Vercel holds (`gh secret set CRON_SECRET`, then paste the value). Without it `measured-refresh.yml` fails closed and `ask-eval.yml` skips the call with a notice.
- Alternative with no GitHub secret: in the Vercel dashboard, open the project, Settings, Cron Jobs, and use Run on `/api/psi-refresh`. Vercel sends the `CRON_SECRET` bearer itself. That route covers `psi` only; the `ask` tag has no cron path, so use the workflow for it.
- The page updates on the next visit after the call: the old copy is served once while the new one renders, then every visit gets the new one.

## Debugging

| Symptom                    | Where to look                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `/api/healthz` 503         | Redis did not answer the ping; check the Upstash dashboard |
| `/api/status` `stale: true` | `meta:psi-last-run` missing or older than 25h, so the PSI cron failed; check `/api/psi-refresh` |
| `/api/ask` returns 503     | `ASK_ENABLED` off, a spent month or day spend budget, or Redis down                      |
| `/api/ask` stream cuts off | 15s watchdog, Layer-1 egress guard or provider failure (`STREAM_ERR_SENTINEL`)           |
| Push blocked               | inspect the main-target guard, branch name or `pnpm verify` failure in `.husky/pre-push` |
| CLS / visual regression    | regenerate Argos baselines via the `visual-baseline-regen` skill                         |
| Client error in prod       | it was POSTed to `/api/log` (`err:{release}:{date}:{fingerprint}`, 7-day TTL; repeats of one fingerprint only bump `errn:{release}:{date}:{fingerprint}`) by `error-bridge.client.ts`  |
| Contact message stuck      | `contact:outbox` holds ids waiting for the `/api/contact-retry` cron (04:00 and 16:00 UTC); a 202 `queued` response put it there |
| A gated job skipped on a PR | `detect-changes` found no path in its list; read `scripts/ci/detect-changes-paths.ts` |
| `ask:eval` red in CI       | the gate failure code printed by the run (`lib/eval/ask-grading.ts`); the artifact `ask-eval-result` holds every graded item |

See `UI_PATHS`/`APP_PATHS` in `scripts/ci/detect-changes-paths.ts` for the current CI path filters. Every git-tracked root, `scripts/` and `.github/actions/` file must be in `AI_PATHS`, `APP_PATHS`, `UI_PATHS` or `IGNORED_PATHS`; `AI_PATHS` is computed from the import closure of the ask route and the eval runner, so an imported module cannot be missed; `check:detect-changes-paths` fails otherwise, so a new file cannot skip the gated jobs.
