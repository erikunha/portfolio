# Workflows

> Local development, build, testing, CI/CD, releases, and debugging - from scratch.

## Prerequisites

- Use `.nvmrc` for the local Node version. `package.json` accepts only that major, which is also what Vercel builds and runs with, requires pnpm 10+, and pins the package manager to `pnpm@10.34.10`.
- Install: `pnpm install` (CI uses `--frozen-lockfile`).
  One lifecycle script runs with it: `prepare` installs the Husky hooks through `scripts/install/prepare-hooks.ts`, skipped when `CI`, `VERCEL` or `NODE_ENV=production` is set. pnpm also applies `patches/next@16.5.2.patch`, which empties Next's two legacy polyfill bundles.
  Left in place they push `bundle-check` past its cap and trip the Lighthouse legacy JavaScript insight.
  A Next bump follows [Upgrading Next](#upgrading-next); `scripts/__tests__/next-polyfill-patch.test.ts` fails until the patch matches the installed version.
  `patches/web-vitals@6.2.3.patch` is applied too. It keeps LCP and INP when a page view ends early, and a `web-vitals` bump must remake or drop it.
- A full local run needs the env vars in `.env.example` (Upstash, AI Gateway, Resend, PSI). The public pages have fallbacks for missing services. Ask budget reservation needs Redis and fails closed without it. The contact form sends the message with no stored copy when Redis is missing, up to a cap per server instance. See doc 05 for each failure mode.

## Local development

| Command                         | Purpose                                              |
| ------------------------------- | ---------------------------------------------------- |
| `pnpm dev`                      | Turbopack dev server                                 |
| `pnpm build`                    | production build (PPR)                               |
| `pnpm start`                    | serve the production build                           |
| `pnpm check` / `pnpm check:fix` | Biome lint + format                                  |
| `pnpm typecheck`                | `tsc --noEmit` (strict, TypeScript 7)                |

> **Gotcha:** `pnpm build` rewrites `next-env.d.ts`'s route-types import to the prod path; `pnpm dev` rewrites it back. Inspect any `next-env.d.ts` diff after switching build modes before deciding whether to keep it.

## Other commands

| Command | Purpose |
| --- | --- |
| `pnpm verify:staged --plan` | Preview the staged paths and selected Vitest files |
| `pnpm verify:staged` | Run the pre-commit checks on the index |
| `pnpm verify:push` | Optional diagnostic for the branch diff. Runs static gates and selected tests, with a full suite fallback |
| `pnpm test` | Vitest: the `unit-dom` project (jsdom, `*.test.tsx` and `*.dom.test.ts`), the `policy` project (`__tests__/meta`, `__tests__/ci`, `scripts/__tests__`) and the `unit-node` project (the rest). `pnpm test:node`, `pnpm test:dom` and `pnpm test:policy` run one; `pnpm test:fast` runs `unit-node` and `unit-dom` |
| `pnpm check:ratchet` | The counts in `scripts/gates/ratchet.json` (boundary edges, gates without a seeded violation, test comments, the Biome counts of unnamed numbers, function limits and `void` promises in production code, and the unit suite counts that `pnpm check:unit-counts` prints) may only fall; a count that fell must be lowered there |
| `pnpm check:comments` | No comment in production code, scripts or configs except a machine directive; test comments are a ratchet count |
| `pnpm boundaries:report` | Lists every import edge that breaks the target layout of ADR 0001 and 0002, by rule |
| `pnpm check:no-dashes` | No em or en dash and no conflict marker in any tracked text file; the `next dev` block of `AGENTS.md` may hold dashes |
| `pnpm lint:semgrep` | Pinned Semgrep scan with a SARIF report; run it locally only when asked. CI blocks on new findings through `lint:semgrep:baseline` |
| `pnpm lint:semgrep:baseline` | Scans, then compares findings with `tests/fixtures/semgrep/baseline.json` by rule, path and matched code, not line. Exit 1 lists new findings; fixed ones are reported. `-- --update --why <reason>` rewrites the baseline and keeps entries the scan could not show are gone |
| `pnpm test:mutation` | Stryker mutation run with static mutants ignored |
| `pnpm check:mutation-dry-run` | Stryker's initial test run over the whole suite in its own sandbox and worker pool; names each test that fails there before the weekly run (about 5 minutes) |
| `pnpm mutants:compare <base> <scope.txt>` | Runs Stryker on the tests of `<base>` and on those of the working tree, reusing no result. A held result is measured a second time after. `STRYKER_COMPARE_CONCURRENCY` sets how many test processes it starts. Exits 1 when a mutant killed before survives after, and 2 when any mutant was not measured or no test file differs from `<base>`. `scope <coverage-summary.json>` lists the executed production files as a scope, without test files |
| `pnpm faults:run <list> <scope> <result>` | Puts each fault of a list into the source, runs the related tests and restores the file. A missed fault is recorded, not a failure; a fault it could not measure exits 2 and writes no result. `compare <before> <after>` exits 1 when a caught fault is no longer caught, and 2 when `<after>` was not made on the current tree or no test file differs between the two runs. The faulted files must have no uncommitted change; other files may |
| `pnpm check:discovery` / `pnpm check:lastmod` | Fail when `llms.txt`, `agent.json`, `ard.json` or the title line of `README.md` differ from what `content/` renders, or a page or `content/` file changed without a new sitemap date. Both write nothing and compare file contents, so no git history is read |
| `pnpm generate:city-shaders` / `pnpm check:city-shaders` | Writes `features/home/github/engine/shaders.ts`, the minified GLSL, from the readable `shaders.source.ts` beside it / fails when the committed file differs from what the source renders. Edit the source, never the written file |
| `pnpm check:test-integrity` | Fails a focused test (`.only`), a test body with no assertion, a skip with no reason string, an untagged fixed real-time wait and an untagged read of application source (the tag is `behavioral-test-allow`) |
| `pnpm bump:tool <name> <version>` | Rewrites every copy of a pinned scanner version (`gitleaks` or `semgrep`) and, for gitleaks, its sha256 from the release, checked against the downloaded tarball. It writes nothing on an unknown tool, a version that is not `X.Y.Z`, a missing release, a hash mismatch or a copy that differs from the pin. A release younger than 7 days needs `--allow-young` |
| `pnpm regenerate` | Rewrites every generated file that needs neither a build nor a browser (decision index, changelog, the discovery files and the title line of `README.md`, sitemap dates, `docs/generated`, `docs/feature-map.md`, `public/og.png` when its inputs changed, which needs the Playwright Chromium, and the assistant prompt baseline, whose diff you read before the commit). It ends by naming what it leaves to a decision or a build, with the command for each. It does not rewrite the resume PDFs. It refuses to lower a gate scan floor; after deleting files on purpose run `pnpm baseline:docs --only gate-scan-counts --allow-lower` |
| `pnpm decisions:index` / `pnpm check:decisions-index` | Rewrites the decision index after a new entry / checks it against the entries, and fails when a record of the merge base is gone without a line in `docs/decisions/removed.md` (CI names the base in `DECISIONS_BASE`; locally it is `origin/main`). When a push names a previous commit that the clone does not have, after a history rewrite, it compares with every commit that changed a decision and that `HEAD` reaches; a decision the rewrite removed from all of them is not reported |
| `pnpm changelog:sync` | Regenerates the design-system changelog page from `(design-system)`-scoped commits |
| `pnpm run doctor` | Read-only check of the local setup (Node, pnpm, gitleaks, hooks, browsers and more); names a fix for each failed check |
| `pnpm vitals:report` | Reads the stored field vitals from Redis and prints a summary (`--week`, `--release`, `--route`, `--json`) |

### Measured

A fault or a mutant is caught only when a named test failed because of it in a run that finished cleanly. A timeout, a crash, a worker that did not start, an error outside a test, a missing report and a status the tool does not know are not measured. Then both commands exit 2 and never say `held`.

An error outside a test includes a `beforeAll` that fails inside a `describe` and a rejection that nothing handles. The Vitest runner of Stryker reports such a run as a kill, so `mutants:compare` runs Stryker with `scripts/gates/stryker-measured-runner.ts`, which reads the errors from Vitest and marks the kill as not measured.

A flaky failure must not count. `faults:run` runs each caught fault twice and requires the same failed tests both times. `mutants:compare` requires every mutant to stay detected in a second run of the working tree before it says `held`.

The run before must come before the change. Both commands refuse when no test file differs, a test file being one under `__tests__/` or `tests/`, or named `*.test.*`, `*.spec.*`, `*.e2e.*`, `*.contract.*` or `*.setup.*`.

Two things no command checks: that nothing was removed before the first run, and that the scope names every production file the changed tests run. A verdict of `held` is worth only as much as those two.

An endless synchronous loop never reaches a test timeout, so `faults:run` also limits each test run on the wall clock. The run without a fault has 10 minutes. Each faulted run has 5 times what that run took, and at least 120 seconds. At the limit the tool stops the run and its child processes, restores the file and reports the fault as not measured. `mutants:compare` relies on the timeouts of Stryker.

| Mutant before | after `Killed` | after `Survived` or `NoCoverage` | after anything else |
| --- | --- | --- | --- |
| `Killed` | held | lost, exit 1 | exit 2 |
| `Survived` or `NoCoverage` | held | held | exit 2 |
| anything else | exit 2 | exit 2 | exit 2 |

Anything else is `Timeout`, `RuntimeError`, `CompileError`, `Ignored`, `Pending`, a new status, a `Killed` with no named test or by a Vitest timeout, and a `Survived` that ran no test. The comparison runs static mutants too. A fault result records its run and a hash of every file git sees, so `compare` refuses one run given twice and an `<after>` from another tree. Two limits stay: a flaky failure counts as caught, and Stryker does not report an error thrown beside a failed test.

`pnpm verify --verbose` prints every step's output. `pnpm check:mutation-changed` defaults to `--base origin/main` and applies the per-file `thresholds.break` floor.

## Checking staged changes

1. Stage the files and read `git diff --cached`. Run `pnpm verify:staged --plan` to see the staged paths and the selected tests.
2. Compare the plan with the diff. The agent adds focused checks for effects outside the import graph. For example, a stylesheet can change a layout without changing any Vitest imports. Check the affected screen and record the result under [Done means verified](../AGENTS.md#done-means-verified).
3. Commit. Pre-commit runs `pnpm verify:staged` against an isolated copy of the index. It runs Biome (`pnpm check:staged`), Gitleaks (`pnpm gitleaks:staged`) and Vitest on changed tests and tests that import changed modules directly or indirectly. An empty selection never triggers the whole suite.
   The snapshot shares installed dependencies. Reinstall from the matching lockfile if dependency inputs change. If the index or HEAD moves during the check, review the new diff and retry.
4. Push. Pre-push guards `main`, checks the branch name and checks whitespace in the pushed diff. GitHub Actions runs the full suite by default.

## The verify chain (the local CI mirror)

Use the local CI mirror for diagnostics. `pnpm verify` runs the static gates, then the unit suite if all gates pass. `pnpm verify:static` stops before the suite.
After a red run, the next `pnpm verify` or `pnpm verify:push` in the same worktree runs the failed steps first. A failed unit run is narrowed to the test files it named, including a file over the 45 second budget.
If they still fail, the run stops: every other step shows as skipped, or as `reused` where the rule below applies. Once they pass, everything else runs. A refused machine lock is not a failure: the static steps run, the suite shows the lock reason, and the earlier failure stays recorded.
A static step that passed on an identical tree does not run again only when its manifest row declares `contentOnly`, which says its result depends on file content alone: it shows as `reused`, with the time and commit of the run that passed it. A new gate has no declaration, so it always runs until someone adds one. `typecheck` (reads `.next/types`), `check:client-naming` (reads an environment variable), `check:decisions-index` (reads `HEAD`, the `origin/main` merge base and `DECISIONS_BASE`) and the unit tests are never reused. A step loses its saved pass when it starts and saves a failure when it ends, so after an interrupted run a step that started and did not finish runs again, while a step that never started keeps its earlier pass for the tree that pass was saved on.
`pnpm verify --fresh` and `pnpm verify:push --fresh` ignore the record and run everything.
The record is `verify-record.json` at the path `git rev-parse --git-path verify-record.json` prints, one for each worktree. A record that is missing, unreadable, from another version or older than 72 hours gives a full run.
An identical tree has the same content in every tracked and new file, the same index file list, the same Node version and the same installed packages (`node_modules/.pnpm/lock.yaml`). No pass is saved when a tracked or new file was written during the run, even if its content was put back. Two limits: a file created and removed during a run is not seen, and ignored files are not compared, so use `--fresh` after you change one that a check reads.

`scripts/ci/verify.ts` runs the `verify` rows of `scripts/gates/manifest.ts` in parallel (cap 4, `--concurrency <n>`), in manifest order.
`test:coverage` waits for every static step, so a simple error shows in seconds instead of after the suite. The one exception is a unit run that failed last time: it is tried again first, beside any static step that also failed. The static steps are independent of each other.
One table prints, a failed step shows its output and the next step the manifest records, and any failure exits 1:

```
typecheck, then test:coverage (Vitest with the coverage thresholds)
check (Biome, warnings fail), validate-content, check:client-naming,
check:shell-dom-writes, check:css-ownership, check:dep-pinning, check:dependency-vetting,
check:harness-size, check:component-docs, check:section-order, check:doc-drift,
check:decisions-index, check:baseline-docs, check:discovery, check:lastmod,
check:city-shaders,
check:no-dashes, check:detect-changes-paths,
check:test-integrity,
lint:contrast, lint:css-tokens, check:ratchet, check:comments
```

Every manifest row carries either a `fixture`, a test file that shows the gate can fail, or a `fixtureGap`, the reason there is none.
`scripts/__tests__/gate-manifest.test.ts` fails a fixture that no unit, Redis or browser suite runs, and `check:ratchet` holds the number of gaps.
The gaps left are `build` and the four component browser projects.

A fixture goes through what the gate runs.
For a command gate it spawns that command on a temporary tree with a violation and expects the failing exit code; `__tests__/helpers/gate-command.ts` reads the command from the manifest and `package.json`.
For a browser gate it calls the helper the specs call.
`pnpm gates:blind` proves it for the command gates.
In a scratch copy of the working tree it replaces one command with `true` and requires the fixture of that row to fail.
It blinds each `&&` part of the `package.json` script, or the manifest command when the row has no script.
It counts a row as proved only when the test report of its fixture holds a failed assertion.
It runs on request and in no CI job, and needs `REDIS_TEST_URL` for the `contact-redis` row.
It exits 1 when a fixture stays green, and 2 when a run could not be measured, with the last lines of that run.
It leaves out a row with a `fixtureGap` and a row whose fixture is a browser spec.
Three limits remain.
No runner executes the `gitleaks` row, because `ci.yml` and `ci:full` spell their own arguments.
Its seed proves only that the command written in that row starts `gitleaks` with those arguments and passes its exit code on; the self test proves detection.
The page browser projects seed the word helpers only.
The visual comparison seed runs in the `chromium` project only.

Three `quality-fast` steps are not in the chain: the branch-name lint (the pre-push hook enforces it), the commit-message lint (the commit-msg hook) and `check:dead-code` (a `ci:full` stage).

### Diagnosing a branch diff

`pnpm verify:push` (`scripts/ci/verify-push.ts`, rules in `scripts/lib/push-selection.ts`) runs the static gates and selects tests from the branch diff. By default it compares with the merge base of `origin/main`. With `--stdin` it reads Git ref lines and compares each remote SHA with `HEAD`, using the merge base for a new branch. The summary includes uncommitted and untracked files because the checks read the working tree. `--plan` prints changed files, selected tests and reasons without running checks.

A selected run holds three sets:

- The tests that import a changed file, through the module graph of `vitest related`.
- The whole `policy` project.
- Every test that reads files or spawns processes, or imports a module that does. The text pattern is the one in `docs/policy-test-ledger.md`, plus imports of `fs` and `child_process`, `import.meta.glob` and a dynamic `import()` of a computed path.

The full suite runs, as `pnpm test:coverage`, when any of these holds:

- The range cannot be resolved: git passed no ref, the remote commit or `origin/main` is missing, or a pushed commit is not `HEAD`.
- A file is deleted, renamed or changes type.
- A change touches a `package.json`, the lockfile, `pnpm-workspace.yaml`, `.npmrc`, `.nvmrc`, a `tsconfig` or a `*.config.*` file.
- A change touches a file under `tests/`, `__tests__/` or `__mocks__/` that is not a test, a Playwright spec or a snapshot image.
- A change touches the selector, `verify.ts`, the gate manifest or the policy test ledger.
- A changed path matches no rule. Code under the source folders goes through the module graph. Markdown, stylesheets, `docs/`, `public/`, `.github/`, `.husky/` and Playwright specs are covered by the tests that read files. Any other path is unclassified.
- The selection itself fails.

A selected run skips coverage thresholds. The selection assumes the remote tip already passed. CI runs the whole suite on every pull request.

`pnpm ci:local` == `pnpm verify`. `pnpm run ci` == `verify + build + bundle-check + route-js-check`; type `run`, because pnpm reads `pnpm ci` as its own command. `pnpm ci:full` includes all of them.

The static steps above also run in `quality-fast`, except `typecheck`, which has its own job; each prints its own failure message. The budget gates (`bundle-check`, `route-js-check`, `gates:critical-bytes`, `gates:flight-payload`) need a build. So does `scripts/gates/check-process-shim.ts`: it parses every client chunk, finds the `process` shim and the modules that load it, and fails on a read other than `env` or an `emit` behind a `typeof` test, on the object passed on, and on a build with no shim or no reader.

### One heavy run at a time

A unit test file over the 45 second budget fails the run. The message names the file, the load average and the CPU count of the machine, so a slow file can be told apart from a loaded machine. The time counted is wall time, waits for child processes included. A file whose cases each start processes runs those cases concurrently, each in its own directory.

Heavy runs on one machine that overlap fail tests through load alone, so they queue on a lock (`scripts/lib/machine-lock.ts`).
Every worktree of the same user shares the lock file `~/.cache/erik-portfolio/heavy-checks.lock`.

| Command | Takes the lock |
| --- | --- |
| `pnpm verify`, `pnpm ci:local` | For the unit suite. The static gates run without it |
| `pnpm verify:staged` | During test discovery and execution for a nonempty change, except with `--plan` |
| `pnpm verify:push` | For the unit suite, full or selected |
| `pnpm ci:full` | From the first stage that runs to the end of the run. A nested `ci:local` does not wait for it |
| `pnpm verify:static`, `--plan`, `--list` | Never |

A waiting run prints the holder's pid, worktree, stage and start time. It waits up to 2 hours, or `HEAVY_LOCK_WAIT_SECONDS`.
Past that limit nothing heavy runs: `verify` and `verify:push` show the suite as skipped and exit 1, and `ci:full` shows its stages as not-run and exits 3.

The operating system releases the lock when the holder ends, even on `SIGKILL`. There is no stale lock to delete, and deleting the file while a run holds it lets a second run start.
Processes that survive a killed holder (a test worker, a server, a container) do not keep the lock.
It uses `lockf` on macOS and `flock` on Linux. When the tool cannot lock, the run says so and continues without the lock.
A GitHub runner (`GITHUB_ACTIONS=true`) takes no lock.

`pnpm test`, `pnpm build`, `pnpm test:e2e`, the mutation commands and other projects on the machine do not read this lock.

## Local CI diagnostics

Use `pnpm ci:local` or its alias `pnpm verify` for static checks and unit coverage.
Use `pnpm gates:runtime` to diagnose a build or browser issue with axe, Chromium and Lighthouse.
Use `pnpm ci:full` to reproduce CI stages locally. It exits 0 on success, 1 on failure, 2 on invalid arguments and 3 if a required stage could not run.

`pnpm ci:full` (`scripts/ci/ci-full.ts`) runs the checks CI runs, on this machine, one stage at a time.
Nothing runs in parallel.
By default it uses the host's Node, browsers and fonts, and only the `contact-redis` stage needs Docker.
`--linux` adds the Linux e2e stages, which run in Docker.
Each stage's output streams to the terminal, the run stops at the first failed stage, and a table of passed, failed and not-run stages with their durations ends the run.

After a red run, the next `pnpm ci:full` in the same worktree runs the failed stages first, as long as `--only` and `--from` select them.
A Playwright stage on this machine first runs only the spec files its report named; a Linux stage runs whole.
A passing run of failed files only reads `partial`, never `passed`; one that ran no test gets no row, and the stage runs whole.
The six build gates and every stage that serves the build need `.next` built by the `build` stage from the current tree. A plain `pnpm build` is refused too, and the failure prints the command that builds and runs the stage.
When one of them failed before, the `build` stage runs first.
If they still fail, the run stops and every other stage shows as not-run, unless `--keep-going` is set.
When a stage ends, the runner ends what it left in its process group.
When the runner is stopped or killed, a helper process ends the process groups of the running stages and the descendants it can still reach from them; if it cannot start, the run says so and goes on.
The helper ends no process that left its group and lost its parent, and no Docker container: the next run removes the containers of a run that is gone.
Once they pass, every other stage runs, and a stage that ran only its failed files runs again whole. No stage pass is reused, so exit 0 means every stage passed in that run.
Inside the `ci:local` stage, `pnpm verify` still reuses a static check that passed on the same content; `--fresh` reaches it and runs everything.
Failed unit test files are narrowed inside the `ci:local` stage, by `pnpm verify`.
The stages are saved in the record described under "The verify chain", under names that start with `ci:full/`, as each stage ends, so an interrupted run keeps what already failed.
A Linux stage is saved per `--linux` scope, and `commitlint` per `--base`, so a narrower run never clears the failure of a wider one.
A record that is missing, unreadable or older than 72 hours, or a failed stage that no longer exists, leaves the declared order.


Stages, in order:

1. `ci:local`: the verify steps (Biome, types, content, gates, unit tests with coverage).
2. commitlint over `base..HEAD`, the gitleaks fixture self-test, gitleaks over the full history.
3. Audit, the lockfile publish-trust check, tool pins, dead code, the mutation canary, and the Semgrep self-test, false-positive baseline and findings baseline on the pinned version.
4. Build, `bundle-check`, the process shim reads gate, `route-js-check`, `gates:critical-bytes`, `gates:flight-payload`, `check:route-table`, then `contact-redis` (`pnpm test:redis` against a `redis:7-alpine` container).
5. a11y, then the lab INP guard.
6. Functional e2e, one project at a time: two workers, then the `@timing` specs of that project alone in one worker.
7. Visual on chromium, then chromium-mobile, with no Argos upload.
8. local-components-spec on chromium, with this machine's baselines and no CI switch.
9. Lighthouse desktop, then mobile, with the report written to disk.
10. With `--linux` only: the Linux e2e stages for webkit-desktop, webkit-mobile, their two `-components` projects and chromium.
    Docker runs one WebKit worker or two Chromium workers per stage, then the `@timing` specs alone in one worker.
    `--linux=all` adds chromium-mobile, chromium-components and chromium-mobile-components, so the stages cover the eight projects of the `e2e-functional` matrix (`LINUX_PROJECTS` and `LINUX_ALL_ONLY_PROJECTS`).

Every stage that serves the build starts a fresh `pnpm start` on a free port, waits until the process answers, runs, and then stops it and every process in its group.
That also happens when the stage fails or the run is interrupted.
A serving stage refuses a `.next` that was not built from the current tree.
The build stage writes a stamp that records the commit, the tracked edits and a hash of every untracked file, so editing a file after the build, or resuming with `--from` on an older build, fails the stage instead of verifying old code.

| Flag | Effect |
| --- | --- |
| `--base <ref>` | Start of the commit range for commitlint. Default `origin/main`; an unknown ref exits 2 before any stage runs. |
| `--from <stage>` | Resumes at a stage. The stages before it are reported not-run. |
| `--only <stages>` | Runs only the named stages (comma separated); the others are reported not-run. `--only` and `--linux` each exit 2 when given twice. It is how a Linux stage is reached after one `build`: `--linux=gate --only build,linux-e2e-webkit-desktop`. |
| `--keep-going` | Continues after a failed stage. |
| `--fresh` | Ignores the record of what failed and runs in the declared order. The `ci:local` stage gets the flag too, so it reuses no static pass. |
| `--linux[=scope]` | Adds the Linux e2e stages. `gate` runs `LINUX_GATE_SPECS` and `LINUX_GATE_COMPONENT_SPECS`; `changed` (a bare `--linux`) adds the specs Playwright's `--only-changed` reports since the merge base, with the visual, accessibility and INP specs dropped (a listing that times out, exits non-zero, prints nothing readable or reports a Playwright error fails the stage and names the cause; an empty listing adds no spec, and the run prints how many it added); `all` runs every spec of each of the eight matrix projects as CI does, three more stages than the other scopes; naming one of those three with `--from` or `--only` under another scope exits 2. Off by default; without it the table lists `linux e2e` not-run. |
| `--list` | Prints the stages with their commands and the declared not-run checks. Runs nothing and verifies nothing. |

Exit codes: 0 every stage passed; 1 a stage failed; 2 bad arguments or an unknown base; 3 nothing failed but a stage did not run (a missing `gitleaks` binary or Docker, no Semgrep at the `ci.yml` pin installed or runnable through `uvx` or `pipx`, the stages before `--from` or left out of `--only`, or a machine lock that did not free in time).

The stage list is the exported `STAGES` in `scripts/ci/ci-full-stages.ts`: the `ci:local` stage, then the `ci-full` rows of `scripts/gates/manifest.ts` in manifest order.
Checks that spend model credits (`ask:eval`, `ai-eval.yml`) and jobs that need GitHub (`ci-gate`, `dependency-review`, `coverage-comment`, `attest-build`) are listed in `NOT_RUN` with a reason and appear as not-run, never as passed. So are `detect-changes`, `performance`, `test` and `unit-coverage`, which other stages replace or make needless.
The Semgrep scan is a stage too: `semgrep-baseline` runs `scripts/gates/check-semgrep-baseline.ts`, which fails on a finding that `tests/fixtures/semgrep/baseline.json` does not hold.
The Semgrep self-test, false-positive baseline and findings baseline block `ci-gate`, so they run as stages on the version `ci.yml` pins.
When the installed `semgrep` differs, `uvx` (else `pipx`) runs the pinned version through a wrapper in the work directory.
With neither runner, each is reported not-run with the installed version, the pinned version and the missing runners.

Native functional Playwright stages run with `CI=true` (retries, `failOnFlakyTests` and `forbidOnly` as in CI) against `E2E_BASE_URL` set to the served port. A page project runs twice in its stage: every spec but `@timing` with `--workers=2`, then `--grep=@timing --workers=1`. A component project runs once with `--workers=2`.
Each webkit project and chromium run once instead of in shards.
The design-system components spec runs inside both visual stages with the job's `E2E_DS_COMPONENTS_VISUAL`, and once more in its own stage without `CI`, which compares this machine's baselines.
Lighthouse runs from a copy of the two `lighthouserc` files whose urls point at the served port and whose upload target is the work directory, so nothing goes to public storage.

A Linux stage is one `docker run` of `mcr.microsoft.com/playwright:v<version>-noble`, with the version read from the `@playwright/test` entry of `pnpm-lock.yaml` and no `--platform`, so an arm64 host runs the arm64 image natively.
The repository is mounted read-only at `/work`, with volumes for `node_modules` (keyed by the lockfile hash) and the pnpm store.
The container has a two-CPU quota. Each Mesa software renderer uses one thread for rasterization (`LP_NUM_THREADS=1`).
The runner verifies the production build before starting Docker. The container copies the read-only build from `/build` into its own writable `/work/.next`, excluding the cache.
It installs Linux dependencies with `pnpm install --frozen-lockfile --ignore-scripts` and starts Next on container loopback with the CI links fixture.
Playwright starts after the server responds. A readiness failure prints the server log and fails the stage.

Footer tests with JavaScript wait for streamed sections and fonts before measuring layout. The reboot test also waits for the shell form to accept input.
Page-edge and reading-layout tests use one page per route for all seven widths. They read layout after each resize without waiting for a painted frame: in Linux WebKit, software rendering of the CRT layers at the mobile pixel ratio takes seconds per frame. They cover CSS layout, not layout that a script applies after the resize.
Each site map width opens a fresh page in its own test so slow rendering at one width cannot consume the time available for another.
The footer counter test opens a desktop viewport inside both WebKit projects. It sets the desktop pixel ratio explicitly because a new context can inherit the phone scale even with touch and mobile layout off.

A missing Docker binary, a stopped daemon, a failed image pull or a pull past `DOCKER_PULL_TIMEOUT_MS` (20 minutes) reports the stage not-run (exit 3).
A red spec fails the stage (exit 1).
The runner removes the container when the stage ends or the run is interrupted.
The visual specs never run in the container, because local container pixels are not qualified against the Ubuntu runner that renders the Linux baselines.

Each stage runs with the workflow-level `env:` of `ci.yml` merged with the `env:` of the jobs it mirrors (the job wins), and with `CI=true`, which only `local-components-spec` unsets.
A value that contains a `${{ ... }}` expression, every `secrets.` reference included, cannot be reproduced.
The run logs it as not-reproduced for the stage, and `--list` prints it.
`scripts/__tests__/ci-full-workflow-env.test.ts` holds this.

Stages get only the environment allowlist in `scripts/ci/ci-full-run.ts` (`ALLOWED_ENV_NAMES` and `ALLOWED_ENV_PREFIXES`) plus the stage's own env, so a secret exported in the shell cannot reach them.
Every key named in a `.env*.local` file (names only) is blanked, so the app cannot reach real Redis or Resend.

`scripts/__tests__/ci-full-stages.test.ts` fails when `ci.yml` gains a job with neither a stage nor a `NOT_RUN` entry, when a `run` step of a mirrored job has no stage, no place in the `ci:local` chain and no named exception, when a Playwright project of the matrix is not run, and when a build or server env differs from the workflow's.
`scripts/__tests__/ci-verify-parity.test.ts` fails when a `quality-fast` step is in neither the chain nor the named CI-only list.

## Testing

- **Unit (Vitest):** behavioral assertions only; `pnpm check:test-integrity` bans `readFileSync`-style source-grep tests. Run `pnpm test` / `pnpm test:coverage` / `pnpm test:watch`.
- **Redis (Vitest project `redis`):** `*.redis.test.ts` files run only through `pnpm test:redis`, never in `pnpm test`.
  They need a disposable Redis 7: `docker run -d --rm -p 6379:6379 redis:7-alpine`, then `REDIS_TEST_URL=redis://127.0.0.1:6379 pnpm test:redis`.
  Each run takes a database of that server for itself, starting at the one in the URL, so two runs do not erase each other's data.
  Without the variable the run fails with a blocker message.
  A URL that is not loopback is refused, because the project flushes the database.
  Its files share one database and run one at a time. `VITEST_MAX_WORKERS` and `--maxWorkers` do not change that.
  The Stryker configuration removes `VITEST_MAX_WORKERS`, because each Stryker test runner needs one Vitest worker. Use `--concurrency` to set how many runners run.
  For effect-driven focus, await the focus assertion with `waitFor`; finding the element only establishes that it rendered.
- **a11y (axe-core):** `tests/a11y/axe.spec.ts` is a zero-violation gate over every design-system route, `/links`, `/links/en`, the six reading views (CV, summary and privacy in both languages) and the home in both languages.
  Design-system routes, reading views and the home are also scanned at 390px.
  It also scans the open section drawer at 390px, the contact form error state (desktop and 390px), the open timezone combobox and the offline notice.
  A separate run checks WCAG 2.5.3 label-in-name on `/`, `/pt`, `/cv`, `/pt/cv`, `/summary`, `/privacy` and `/links`.
  Every WCAG scan includes `wcag22aa`.
  `tests/a11y/landmark-best-practice.spec.ts` checks that the content of `/`, `/pt` and `/design-system` sits inside landmarks, at desktop and phone widths.
  CI runs it in the `performance-mobile` job (`pnpm playwright test tests/a11y`), where only the `chromium` project matches it.
- **Lab INP (Playwright Event Timing):** `tests/inp/inp.spec.ts` interacts with the shell input, MOTION toggle, section menu, contact fields and mixer knob on the production build at the mobile Lighthouse CPU slowdown and fails when the 98th percentile interaction of a control is 200ms or more (doc 08).
  CI runs it in the `performance-mobile` job (`pnpm playwright test tests/inp`), after Lighthouse mobile, where only the `chromium` project matches it.
- **e2e (Playwright):** `playwright.config.ts` defines eight projects, and CI runs every one in the `e2e-functional` matrix. webkit-mobile runs as four shards, webkit-desktop as three and chromium as two.
  The other five run whole.
  `__tests__/ci/e2e-matrix-coverage.test.ts` fails if a project or a shard is left out.
  Playwright cuts file-ordered shards by test count, so the Chromium and WebKit page shards set `PWTEST_SHARD_WEIGHTS` to counts chosen from measured run times. A test that asserts a response time in milliseconds carries the `@timing` tag; a bound of several seconds that only catches a hang does not. CI runs those tests in their own step, in one worker, in shard 1 of each page project, after the sharded step, which excludes them. A policy test names the tagged tests and fails when one runs in neither step or in both. `PWTEST_SHARD_WEIGHTS` is a Playwright internal variable: the same test fails if the installed runner stops reading it or a weighted shard set drops a test.
  `__tests__/ci/workflow-step-references.test.ts` fails when a workflow step refers to a step id that no earlier step of its job declares, and names the only steps and jobs that may fail without turning the run red. It also lists every secret a pull request workflow may read.
  The suite runs against `http://localhost:3000` unless `E2E_BASE_URL` points it at another server.

  | Project | Device | Specs it runs |
  | --- | --- | --- |
  | `chromium` | Desktop Chrome, 1280x720 | every spec under `tests/` (a11y, e2e, inp, visual); in CI `e2e-functional` ignores `design-system-components.spec.ts` and `e2e-visual-chromium` runs it (`E2E_DS_COMPONENTS_VISUAL`) |
  | `chromium-mobile` | iPhone SE profile on Chromium | tests tagged `@cross-browser`, plus the `@mobile-visual` tests of `tests/visual/visual.spec.ts` |
  | `webkit-desktop` | Desktop Safari, 1280x720 | tests tagged `@cross-browser` |
  | `webkit-mobile` | iPhone 14 | tests tagged `@cross-browser` |
  | `chromium-components`, `chromium-mobile-components`, `webkit-desktop-components`, `webkit-mobile-components` | the same four devices | co-located `*.e2e.ts` specs under `components/`, `design-system/components/`, `features/` and `app/` (these projects set `testDir: '.'`) |

  The `e2e-functional` job runs `tests/e2e/` for the four page projects and the whole project for the four `-components` projects.
  The three page projects other than desktop Chromium select tests with a Playwright `grep` on the tag, never by spec file name.
  A spec that needs a second browser engine or a phone viewport tags its top-level `test` and `test.describe` calls with `{ tag: '@cross-browser' }`.
  Every other spec under `tests/e2e/` runs on `chromium` alone.
  `__tests__/ci/e2e-matrix-coverage.test.ts` fails on a name-based selector or on a spec that carries the tag on only some of its tests.
  The config sets `fullyParallel: false`, `forbidOnly` in CI, two workers in CI (one in the `@timing` step) and one locally, and `maxDiffPixelRatio: 0.01` for screenshots.
  It adds the Argos reporter when `ARGOS_TOKEN` is set.
  **Browser install.** `e2e-functional` and `e2e-visual-chromium` run in the Playwright image (`container:` in `ci.yml`, `mcr.microsoft.com/playwright:v<Playwright version>-noble`, options `--ipc=host --init`).
  The image ships Chromium, WebKit, Firefox and their system packages, so these two jobs run no `apt-get` and no browser install.
  The tag is the `@playwright/test` version the lockfile resolves, the same image `pnpm ci:full --linux` runs.
  `__tests__/meta/ci-browser-install.test.ts` fails when the tag and the lockfile disagree.
  `scripts/ci/ci-workflow.ts` reads the `container` key so `pnpm ci:full` still parses the workflow, and its native stages run on the host and ignore it.

  The performance legs stay on the runner.
  Lighthouse launches the system Google Chrome that the hosted image carries, and the 0.95 score and 1800 ms LCP thresholds were set against it.
  `performance-mobile`, the leg that runs the axe scan, installs Chromium with `node scripts/ci/install-playwright-browsers.ts chromium` (three attempts, apt retries and a dpkg lock wait).
  Two caches sit before it: browser binaries (`~/.cache/ms-playwright`, key `playwright-<os>-<Playwright version>-chromium`) and the apt state (`APT_CACHE_DIR`, `/var/cache/ci-apt`, key `apt-<os>-chromium-<Playwright version>-<ImageVersion>`).
  The apt restore keys drop the image version, so a new runner image starts from the previous image's `.deb` files.
  The install step's `timeout-minutes: 12` keeps a stalled download from using the rest of the job budget.
  The cache saves only after a green job.
  `__tests__/ci/ci-playwright-apt-cache.test.ts`, `__tests__/ci/ci-playwright-apt-restore.test.ts` and the `install-playwright-browsers-apt-*` tests under `scripts/__tests__/` hold this.
  CI retries a failing test twice so a failure leaves a trace.
  `failOnFlakyTests` fails the run when a test passed only on a retry.
  Playwright records a trace on the first retry (`on-first-retry`). A failed `e2e-functional` job uploads `test-results/` and the preview server log, and a failed visual job uploads `test-results/`.
  `__tests__/ci/playwright-flaky-policy.test.ts` holds the policy.

  Every spec takes `test` from `tests/e2e/_helpers/test.ts`, whose `page.goto` recovers one WebKit navigation stall that Playwright cannot see.
  A first navigation from `about:blank` can be cancelled in the process swap that `Cross-Origin-Opener-Policy` causes.
  On WebKit, a goto still on `about:blank` 5 seconds in, with its document request started and unanswered, navigates once more and records a `webkit-coop-navigation-stall` annotation, once per test.
  `tests/e2e/_helpers/stall-recovery-reporter.ts` prints every recovery and fails the run when 2 or more tests needed one.
  `__tests__/meta/e2e-navigation-guard.test.ts` fails a spec that bypasses the helper, and `scripts/e2e/webkit-stall-probe.sh` detects the upstream fix.

  On macOS, WebKit build 2413 (Playwright 1.66.1) sometimes hangs at launch, and every test of that browser then fails with `Test timeout` while setting up `page`.
  Read the Linux WebKit result in GitHub Actions.

  A spec that reads streamed content navigates with `gotoSettled` (`tests/e2e/_helpers/streamed.ts`).
  It returns at `domcontentloaded` and waits until no Suspense boundary is pending and every self-hosted font face has loaded.
  Its `page.goto` has a 12 second timeout, and a timeout fails with the paths and resource types of the requests started and not finished (`tests/e2e/contracts/goto-settled-stall.spec.ts`).
  Use `gotoHydrated` for controls that hydrate on page load (`tests/e2e/_helpers/hydration.ts`).
  For [deferred islands](../ARCHITECTURE.md#client-islands) such as the terminal and contact form, scroll to the section before waiting for hydration.
  See `openShell` in `tests/e2e/_helpers/shell.ts` and [lesson 34](handbook/lessons.md#rules) for the call to `waitForHydration`.
  `tests/e2e/contracts/aria-structure.spec.ts` (chromium only) holds the page outline: `toMatchAriaSnapshot` against `tests/e2e/contracts/aria-structure.spec.ts-snapshots/*.aria.yml` for `/`, `/cv`, `/links` and `/design-system`.
  Each template lists landmarks and heading levels with `children: contain` and regex names, so copy changes and growing lists do not break it, while a missing, extra-level or reordered landmark or section heading does.
  Aria snapshot paths carry no platform or project suffix, so macOS and Linux share one file.
  A second test asserts exactly one `h1` per page, because `contain` cannot see an extra heading.
  Reading views, error states, no-JavaScript recovery and mobile reflow run in all four page-browser projects.
- **Visual regression:** `tests/visual/visual.spec.ts` captures the hero above the fold, the contact section, the shell idle and mid-stream, the hottest-takes section and the footer, plus the route pages `/cv`, `/summary`, `/links/en` and the `/pt` hero, on `chromium` and `chromium-mobile`.
  Baselines live in `tests/visual/visual.spec.ts-snapshots/`, one `darwin` and one `linux` file per capture.
  `argosScreenshot` sends each section capture (not the four route pages) to Argos through `captureForArgos`, which applies the baseline's volatile mask, CSS pixel scale and decorative-canvas stylesheet.
  Each of these captures starts on a whole pixel (`tests/e2e/_helpers/pixel-align.ts`), so a section above that changes height does not mark the sections below it as changed.
  On a pull request the job first waits, up to 20 minutes, for the visual jobs of the `main` run at the merge base (`scripts/ci/wait-argos-reference.ts`), because Argos compares a build against the build of the merge base.
  `tests/e2e/layout/design-system-components.spec.ts` runs in the same job on `chromium` with `E2E_DS_COMPONENTS_VISUAL` set (`playwright.config.ts` ignores it in CI otherwise, so `e2e-functional` does not compare pixels), and keeps one `darwin` and one `linux` baseline per component in `tests/e2e/layout/design-system-components.spec.ts-snapshots/`.
  In CI a missing baseline fails the test instead of being written.
  Pushes and pull requests require both files for every component capture. Local runs and the unit job of a manual `update_visual_baselines` run accept a capture that has only its `darwin` file, so CI can generate the `linux` one.
  A color, layout or typography change requires regenerated baselines (see the `visual-baseline-regen` skill).
  The `update_visual_baselines` input of the manual `ci.yml` run regenerates the Linux ones of both specs as artifacts (`visual-baselines-<project>` and `ds-components-baselines-chromium`).
- **AI eval (`pnpm ask:eval`):** calibration, corpus, then gate, for `/api/ask` ([06](./06-ai-development.md#evaluation-tools)).
  In CI it runs on request, once per LLM content.
  Two lists decide, and they differ.
  `AI_PATHS` (`scripts/ci/detect-changes-paths.ts`) says which pull requests touch the LLM path.
  The content hash (`scripts/ci/ai-eval-hash.ts`) says whether the eval is paid for again.
  It covers only what can change an answer or a verdict.
  The prompt is read by value, from the committed `__tests__/fixtures/system-prompt.baseline.txt`, which the required unit tests keep equal to the system message the route sends.
  Code is read as files: what `evals/ask/runner.ts` imports, minus the files `scripts/ci/ai-eval-inputs.ts` lists as held by the baseline or as unable to change an answer.
  A file on no list counts as shaping the answer, and `scripts/__tests__/ai-eval-pay-inputs.test.ts` fails until it is listed.
  The `ask:eval` scripts, the resolved `ai` and `@ai-sdk/*` versions and `scripts/eval/empty-module.ts` complete it.
  The workflow, `.nvmrc`, `tsconfig.json`, contact and page text, log patterns, budget and publishing code are left to the unit tests.
  `scripts/__tests__/ai-eval-unseen-inputs.test.ts` fails when the eval starts to read a file, compute an import or load a new package.
  The `AI Eval` check in `ai-eval.yml` runs it when the `ai-eval` label is added to an open pull request whose LLM content changed and has no passing run.
  A manual dispatch of `ask-eval.yml` runs it on `main`; no schedule does.

## CI/CD

`detect-changes` (`scripts/ci/detect-changes.ts`, with the path lists in `scripts/ci/detect-changes-paths.ts`) emits four booleans. On any event other than a pull request all four are true. On a pull request each is true when the diff touches its path list, and:

- A changed file that no list and no needs-no-job entry covers sets all four.
- `app` and `ui` also cover the files that app and browser test sources import from outside the lists.
- `ai` is also true when the `ai` package major or any AI dependency version in `pnpm-lock.yaml` changed.
- `ui` is also true when the `browserslist` of `package.json`, or the `overrides`, `patchedDependencies` or `allowBuilds` of `pnpm-workspace.yaml`, changed, and it excludes `evals/**` and `lib/env.test.ts`.
- Changes under `tests/visual/` or `tests/e2e/` set both `app` and `ui`, so baseline-only and e2e-only PRs run the functional and visual jobs.
- A change to `.github/actions/setup/`, which every expensive job runs, sets both `app` and `ui`.
- `contact` covers the contact outbox: `features/contact/server/`, `features/contact/model/`, the contact routes, `tests/redis/`, `vitest.redis.config.ts`, `ci.yml`, the setup action, `package.json`, the lockfile and the import closure of the Redis tests and their config.

`.github/workflows/ci.yml` (workflow `CI`) is the authoritative gate. It runs on every pull request, on a push to `main` and on manual dispatch (input `update_visual_baselines`).
A push to `main` groups the workflow and every job by commit, so each pushed head keeps its own run.
Every other run groups by ref: a newer pull request run cancels the one before it.
No workflow checkout stores the token in the git config (`persist-credentials: false`); `__tests__/ci/checkout-credentials.test.ts` names any job that must.
A `detect-changes` job emits `app`, `ai`, `ui` and `contact` booleans, so `performance` (with its two legs), `e2e-functional`, `e2e-visual-chromium` and `contact-redis` skip on a PR that touches none of their paths, a docs-only PR included.
GitHub treats a skipped required check as satisfied.
`quality-fast`, `typecheck`, `test` and `build` always run, so a docs-only PR still builds and passes the bundle, route-JS, critical-bytes and flight payload gates.
A matrix job skipped at job level reports one unsuffixed check, so matrix-named required contexts (`e2e-functional (chromium-mobile)`) would hang on path-skipped PRs.
Required checks therefore point at always-reporting contexts, and the `ci-gate` fan-in below enforces the conditional jobs.
The ruleset of `main` requires `quality-fast`, `typecheck`, `test`, `build`, `detect-changes`, `ci-gate`, `AI Eval` and `CodeQL`, on a branch that is up to date, and accepts only a squash merge.

Each job is described below. Every always-run job and every job the run requires must succeed for `ci-gate`; any other job may succeed or skip.

| Job | Runs when | What it does |
| --- | --- | --- |
| `quality-fast` | always | branch-name lint, commit-message lint (PR), `biome ci --error-on-warnings`, `validate-content`, client-naming, shell-dom-writes, css-ownership, dependency-pinning, dependency-vetting, harness-size, component-docs, doc-drift, decisions-index, generated-inventory, discovery-files, sitemap-date, no-dashes, section-order, detect-changes-paths, test-integrity, dead-code, contrast, CSS-token, ratchet and comment gates |
| `typecheck` | always | `pnpm typecheck` with a cached `tsconfig.tsbuildinfo` |
| `unit` | always, three shards named `unit (1)` to `unit (3)` | `pnpm audit --audit-level=moderate` (always on a push, only when `pnpm-lock.yaml` changed on a PR), `pnpm check:lockfile-trust` under the same condition (publish trust of each new lockfile entry against the PR base or the previous push, read from the npm registry), the Stryker kill canary (always on a push; on a PR only when the mutation runner files, the canary target `features/links/model/relative-time.ts`, its test or the Vitest global setup changed; it passes only when an assertion Killed a mutant of the target, so a Timeout or a kill in another file fails it, and a missing or corrupted report is an infra failure), then `pnpm test:coverage` for one third of the test files (`UNIT_SHARD` is `<matrix shard>/<job total>`; the audit, the publish-trust check and the canary run on shard 1 only) and a blob artifact of that third |
| `test` | always | the required status check name: succeeds only when every `unit` shard and `unit-coverage` succeeded; runs no repository code |
| `unit-coverage` | after `unit` | downloads the three blobs and runs `pnpm test:merge`, which replays every test result and applies the 80/70/80/80 coverage thresholds to the merged coverage, then uploads the coverage artifact |
| `dependency-review` | PR | blocks high-severity advisories and `GPL-3.0`, `AGPL-3.0` and `GPL-2.0` licenses |
| `coverage-comment` | same-repository PR, after `unit-coverage` | posts the coverage report from the artifact; runs no repository code |
| `build` | after `quality-fast` and `typecheck`, beside `unit` | `pnpm build` with no service credential, a fixed deploy salt and the links feed fixture, the global bundle gate (`--max-client-kb=220`), the per-route JS gate, the critical-path bytes gate, the flight payload gate, the route-table gate (`check:route-table`), then uploads `.next/` |
| `attest-build` | `main`, after `build` and `unit-coverage` | build provenance attestation for the uploaded `.next/`; runs no repository code |
| `performance-desktop` | push, or PR with `app` | two parts, each with every second URL (`scripts/ci/lighthouse-part.ts`): preview server, then `pnpm lhci` |
| `performance-mobile` | push, or PR with `app` | two parts like the desktop leg: Chromium install, preview server, `pnpm lhci:mobile`; then part 1 runs the axe scan and part 2 the lab INP guard |
| `performance` | push, or PR with `app` | aggregator: fails unless both legs succeeded, and runs no repository code. It keeps the `performance` identifier, so a status or doc that names it still resolves |
| `e2e-functional` | push, or PR with `app` | the eight-project matrix, webkit-mobile in four shards, webkit-desktop in three and chromium in two, described under Testing |
| `e2e-visual-chromium` | push, or PR with `ui` | `tests/visual/visual.spec.ts` and `tests/e2e/layout/design-system-components.spec.ts` on `chromium` and `chromium-mobile` (the second spec runs on `chromium` only); the manual run with `update_visual_baselines` regenerates and uploads baselines instead |
| `contact-redis` | push, or PR with `contact` | starts a `redis:7-alpine` service and runs `pnpm test:redis`, which drives the contact outbox Lua through the real Upstash client against it |
| `semgrep` | always | fixture self-test, the false-positive baseline and the findings baseline block; the scan uploads SARIF whether or not it blocks |
| `gitleaks` | always | checksum-verified pinned binary, fixture self-test, history scan |
| `ci-gate` | always | fan-in over every job above |

A manual run runs every job that a push runs.

`ci-gate` runs with `if: always()`, includes gitleaks, semgrep and all build and test jobs above, and is the terminal required status check.

`ci.yml`, `ai-eval.yml` and `codeql.yml` set `GIT_HTTP_LOW_SPEED_LIMIT` and `GIT_HTTP_LOW_SPEED_TIME`, so git abandons a fetch that gets under 1000 bytes a second for 30 seconds and `actions/checkout` can try again, three attempts in all, inside the job timeout.
A conditional job must succeed whenever its own `Runs when` column holds for the run, and may be skipped only otherwise.
On a pull request, an `app`, `ui` or `contact` output other than the literal `true` or `false` blocks.
So do a job missing from `needs`, a `needs` entry with no policy and an event the policy does not model.
`__tests__/ci/ci-gate-job.test.ts` asserts that its `needs` list equals the full job set minus the self-reporting jobs.
`__tests__/ci/ci-gate-policy.test.ts` runs the real step per event and evaluates every job's `if:` against the same scenarios.

Other workflows (none is in `ci-gate`):

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `codeql.yml` | push and PR to `main`, Mondays 03:00 UTC, manual | The `analyze` job runs CodeQL analysis of JavaScript and TypeScript with `.github/codeql/codeql-config.yml`. Its `CodeQL` check is required on `main`; the workflow has no path filter, so the check always reports |
| `mutation.yml` | Sundays 04:00 UTC, manual, and pull requests that change files outside Markdown and `docs/` | A pull request runs the Stryker dry run and scores changed files against its base SHA. A manual `changed` run scores against `origin/main`. The schedule and a manual `full` run execute the dry run and 16 shard jobs, each mutating its own files, then `mutation-score` merges the shard reports, fails the run when it ended without a score (see Weekly mutation score) and writes the score to its summary. |
| `ai-eval.yml` | pull request opened, synchronize, reopened, labeled, edited | Reports the required context `AI Eval`; [how it reports](#how-ai-eval-reports) is below. `AI Eval needed?` runs on every event, with no job-level `if`, installs nothing and reads no secret. It asks for no eval, with a logged reason, for a fork, a pull request that is not open (read live through the API, `pull-requests: read`), a diff that does not touch the LLM path (`detect-changes`), and LLM content equal to the merge base. The content is a hash of the committed prompt baseline and of the code that shapes an answer or decides the verdict (`scripts/ci/ai-eval-hash.ts`, chosen by `scripts/ci/ai-eval-inputs.ts`). For other content it reads the markers of the pull request ref through the cache API (`actions: read`). It passes without paying when the last run of the hash passed, whatever the event and the labels. Without that pass, adding the `ai-eval` label asks for `AI Eval paid run`, the only job that installs, reads the gateway secret and runs `pnpm ask:eval`; it is listed as skipped on every other event. Any other event pays nothing: content that was never evaluated waits, and content whose last eval did not pass fails. The log says `LLM content <hash> <was never evaluated on this pull request \| last failed>; add the ai-eval label (remove it first if it is already on) to evaluate it, about US$1`. The paid job reads the pull request and the markers again, and pays nothing for a closed pull request or for content that another run evaluated since the decision. Each paying run saves `ai-eval-ran-<hash>-<run>-<attempt>` and confirms it before paying, and `ai-eval-pass-<hash>-<run>-<attempt>` after a pass. An event Dependabot triggered (`github.actor`, never the pull request author; its run cannot read the secret, and a person's push or label on a Dependabot pull request is evaluated) reads the same markers and never pays: it passes only when the last run of the hash passed. Every API read fails closed, a Dependabot token that cannot list the caches included. It never publishes to Redis and never removes the label |
| `ask-eval.yml` | manual (inputs `only`, `judge_repeats`) | `pnpm ask:eval`; on `main` it publishes the `ask:eval:latest` result that the Measured section reads. A dispatch with `only` ids runs those ids alone, with no gate and no publishing. On `main` only, it sets `EVAL_PUBLISH=1` and maps the `EVAL_PUBLISH_REDIS_REST_URL` and `EVAL_PUBLISH_REDIS_REST_TOKEN` secrets (the [shared publisher](#refresh-the-pull-request-snapshot-now)) onto `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. A first step fails the run when either is empty, and the script exits 1 when the credentials are missing, the URL is not an http(s) address or the Redis write fails. A dispatch from another branch grades without publishing. A step after the eval records, as the job output `publish_attempted`, that the eval ran on `main` with publishing on, whatever its result: the script publishes before it grades, so a gate failure still leaves a published result. The second job `revalidate-home` (`needs: ask-eval`, `if: !cancelled()`, the eval job not skipped and the output `true`, not `success()`) then posts `POST /api/measured-revalidate?target=ask` with the `CRON_SECRET` bearer so the home shows the new metrics at once, also after a gate failure. That job has no checkout, no install and no third-party action, a read-only token, and is the only job of this workflow that holds `CRON_SECRET`; without the secret it prints a notice and skips, and a failed call is a warning, never a failed eval |
| `measured-refresh.yml` | manual only (`target`: `psi`, `ask` or `all`, default `psi`) | Refreshes the Measured data of the static home now, besides the daily cron. It calls `https://www.erikunha.dev` with `Authorization: Bearer ${{ secrets.CRON_SECRET }}`: `psi` runs `GET /api/psi-refresh`, `ask` runs `POST /api/measured-revalidate?target=ask`, `all` runs `GET /api/psi-refresh` and then `POST /api/measured-revalidate?target=all`. It fails the job on a non-2xx and fails closed with a clear error when the `CRON_SECRET` secret is missing. Read-only token, 5 minute timeout, no third-party action |
| `github-city-refresh.yml` | daily at 03:10 UTC, and manual | Runs `pnpm publish:github-city` with the built-in token and writes one Redis key, `city:snapshot`. It commits and deploys nothing. A run that fails leaves the value of the day before |
| `tool-pins.yml` | Mondays 05:00 UTC, manual | `scripts/gates/check-tool-pins.ts` fails when the pinned gitleaks or semgrep version is behind upstream; `pnpm bump:tool <name> <version>` moves the pin; a nudge, not a merge stop |
| `rollback-rehearsal.yml` | Mondays 06:00 UTC, manual | weekly rollback rehearsal, below |
| `lockfile-resolution-probe.yml` | Mondays 08:00 UTC, manual | resolves every dependency range without a lockfile and keeps one open issue while `ERR_PNPM_NO_MATURE_MATCHING_VERSION` blocks it |
| `high-risk-label.yml` | PR opened, synchronized, reopened | review-focus label, below |
| `smoke.yml` | a successful `Production` deployment status | post-deploy checks: `/api/healthz` on the new deployment address, read with a GitHub identity token that the Vercel project trusts for this workflow only (Trusted Sources, so no secret is stored), canonical `/api/healthz`, the deployed commit on the canonical host, canonical `/api/status` freshness, 7 security headers, apex to www, `/api/ask` and `/api/contact` liveness, and an unknown path in each language answering 404 with the 404 title, one `noindex` tag and no canonical link; the `report` job opens one issue, "Production smoke test found a problem", when a check fails or finds a healthz 503 or stale data, comments on it while the problem lasts and closes it on the next clean run. The issue holds the commit, the check and the run link, never a response body. The `indexnow` job runs after a green smoke job: `scripts/ci/indexnow-ping.ts` checks the public key file, reads the live sitemap and POSTs the URLs whose `lastmod` is within 7 days, or cannot be read, to `https://api.indexnow.org/indexnow`. It uses no secret, targets only `www.erikunha.dev`, logs a warning on any failure and never fails the run |
| `claude-review.yml` | a `/claude-review` PR comment from an owner, member or collaborator | pull-request review, never a merge requirement |
| `claude.yml` | an `@claude` issue, pull request or review line comment from an owner, member or collaborator | assistant with no shell and no edit tools; it can post inline comments |

**Weekly mutation score.** The weekly run and a manual `full` run measure every mutant again and keep no result between runs. Stryker runs with `ignoreStatic`: a static mutant (one that runs only while a file loads) that no test reaches is ignored, because it would rerun the whole suite. A mutant of a module constant (one outside every function and class) is different. The runner of `scripts/gates/mutation-changed-load-time.ts` gives it to the test files that import the file, and switches it on before they load it. Without this, only the tests that load the file inside a test body run it, so the file's own tests never see it. This holds for every run that starts from `stryker.config.mjs`, local and weekly. A constant of a file that no test imports keeps the Stryker behaviour. The same runner turns each unhandled error of a run into one whose message names the test file and the test, so the log of a failed first run shows its cause. The 16 `mutation` jobs each run `pnpm mutation:shard <index> 16` to list their files (the mutate set split by source size, largest first onto the lightest shard) and mutate them with `scripts/gates/stryker-shard.config.mjs`, which turns Stryker's own break threshold off so the score is judged once. Each shard uploads `mutation-report-shard-<index>`. The `mutation-score` job runs after the shards whatever their result. `pnpm check:mutation-weekly --job-result <result> --expect 16 --out mutation-report.json <reports>` exits 1 and names the cause when a shard failed, timed out or was cancelled, fewer than 16 reports arrived, a report is unreadable, the merged report has no scoreable mutant, or the merged score is under `thresholds.break`. It exits 2 when two reports hold the same source. The merged report is the `mutation-report` artifact.

**Changed-file mutation scores.** `pnpm check:mutation-changed` matches changed paths against the source globs and exclusions in `stryker.config.mjs`. Editing or deleting a colocated test selects its source if the source still exists. A file whose diff, with rename detection at 50%, only changes import specifiers and import formatting is not selected, so a move does not count as a change. The run takes up to six files, ranked by lines changed. It names the remaining files in the log and job summary. The weekly run covers them. `pnpm check:mutation-changed` mutates the selected files on one machine. `mutation.yml` splits the same work: `changed-plan` selects the files and cuts them into parts, and `changed-part` mutates one part per job, in parallel, with a 30-minute timeout each. The plan counts the mutants of each file with Stryker's instrumenter, which runs no test. A file with more than 180 mutants is cut between its top-level statements into line ranges of at most 180 mutants each, so no mutant spans a cut. A statement above 180 mutants stays one part, and so does a file with a `Stryker disable` or `restore` comment. The plan job log names each case. A run of top-level statements that hold no function has its mutants evaluated while the file loads. When such a run holds 40 mutants or more, the plan cuts it apart from the rest of the file, and `changed-part` runs those parts with `ignoreStatic` off and only the test files that import the file in the sandbox. Their sandbox is small, so the initial run of the part is short. A part with no importing test file keeps the repository settings, and so does every part of a local run, which mutates whole files. The runner above still gives their constants to the importing tests. A part applies no score threshold. It uploads `mutation-report-changed-part-<index>` when its run is verified, also with a low score. The `changed-files` job (check name `Stryker mutation score of the changed files`) runs after the parts whatever their result. It joins the parts of each file into one result, merges the files with the merge of the weekly run and gives one verdict over all files, as for one run. It fails when the plan job or a part job did not succeed, or a part delivered no verified report, and it names each part that delivered none. It also fails when the parts of a file leave a gap, overlap or come from another source text, or when a part holds another number of mutants than the plan counted. Its `mutation-report-changed-files` artifact holds the merged `mutation-report.json` and the HTML report of each part. With nothing to mutate, no part starts and the check passes with that reason.

An empty selection exits successfully before starting Stryker. When a source is selected, Stryker starts a fresh sandbox inside the checkout and runs Vitest discovery. Full and changed-file runs exclude each other's temporary directories and link the checkout's root `node_modules` directly into their sandboxes. The gate reads the changed Git paths as UTF-8, checks which files Stryker instrumented and matches every planned mutant ID to the final JSON. A filename with undecodable bytes yields exit 2. A declaration file can finish with zero mutants. If two source paths share one key in the native report, the gate cannot assign the score and exits 2.

A completed score below `thresholds.break` on any file exits 1, including a verified score of 0%. The log lists up to 60 surviving or uncovered mutants with the source line and operator, plus the replacement when available. The gate checks that each mutant's start and end are in order and within the source stored in the JSON. Stryker renders a fresh HTML file from that JSON. When it matches the original HTML byte for byte, the run is verified, and `pnpm check:mutation-changed` keeps the two original reports.

**Proving the changed-files job on CI.** Branch from the base, rename a local in a covered `lib/` file (the tests stay as they are) and push: the job is green. Delete most of that file's tests and push: the job is red, its log lists each surviving mutant by line and operator, and the file score is under `thresholds.break`. Restore the tests and push: green again. Record the job durations. The same run works locally with `pnpm check:mutation-changed --base <ref>` against a branch diff. The sandbox of the run leaves out `__tests__/meta`, `__tests__/ci` and `scripts/__tests__`, the repository policy tests that need the checkout's `.git`.

An interrupted runner, a missing planned result, a source with only runtime failures, or a covered survivor that ran zero tests yields exit 2. Missing, malformed or empty reports also yield exit 2. The job records the reason. A run that fails prints the last 40 lines of Stryker's output. It publishes scores, survivor details and report locations only after checking the reports against the plan.

**Dependabot:** both ecosystems in `.github/dependabot.yml`, npm and Actions, set `open-pull-requests-limit: 0`, so Dependabot opens no version update pull request.
The owner bumps with `pnpm up --latest`.
The limit does not count security updates.
GitHub opens them when the repository settings allow it, in the `security` group of each ecosystem.
The rest of the file shapes version updates, so it acts only if the limit is raised: a 7 day `cooldown.default-days` (the same window as `minimumReleaseAge` in `pnpm-workspace.yaml`), the groups `majors` and `rest` (minor and patch), the peer-locked npm groups `ai-sdk` (`ai` and `@ai-sdk/*`) and `vitest` (`vitest` and `@vitest/*`), and no `zod` major or minor bump, the hold in `AGENTS.md`.
`__tests__/ci/dependabot-config.test.ts` fails a cooldown shorter than the pnpm window and a limit other than zero.

**Token permissions:** every workflow sets a top-level `permissions` block of `contents: read` (`{}` for `smoke.yml`), and each job lists only the extra scopes it uses.
`attest-build` takes `id-token: write` and `attestations: write`, and `coverage-comment` takes `pull-requests: write`.
Both run in jobs that only download an artifact and run no repository command (`__tests__/ci/ci-privilege-split.test.ts`).
`semgrep` takes `security-events: write` to upload SARIF.
`claude-review` takes `pull-requests: write`, `issues: read`, `checks: read`, `statuses: read`, `id-token: write` and `actions: read`.
In `ci.yml`, `detect-changes` also takes `actions: read` and `pull-requests: read`, `quality-fast` `pull-requests: read`, `dependency-review` `pull-requests: write` and `e2e-visual-chromium` `actions: read`; `test` and `performance` take no scope (`{}`).
`codeql.yml` takes `security-events: write` and `actions: read`, `ai-eval.yml` `actions: read` and `pull-requests: read` on its deciding and paying jobs and `statuses: write` and `pull-requests: read` on its two status jobs, `claude.yml` `id-token: write`, `pull-requests: write`, `issues: write` and `actions: read`, and `high-risk-label.yml` `pull-requests: write`.
`lockfile-resolution-probe.yml` and the `report` jobs of `smoke.yml` and `rollback-rehearsal.yml` take `issues: write`. In `smoke.yml`, the `smoke` job takes `id-token: write` and `indexnow` `contents: read`.
`__tests__/ci/workflow-permissions.test.ts` fails a workflow with no top-level block or a broader one.

**Lighthouse budgets (LHCI, hard gates in the `performance-desktop` and `performance-mobile` jobs).** Desktop: perf ≥95, a11y =100, best practices ≥95, SEO =100, LCP ≤1800ms, CLS ≤0.05, TBT ≤200ms, interactive ≤2500ms.
Mobile: perf ≥90, LCP ≤3500ms, TBT ≤400ms, interactive ≤4500ms.
`__tests__/meta/lighthouse-budgets.test.ts` fails when an assertion is lowered, warned or turned off.
When a Lighthouse step fails in CI, the job keeps every run of it from `.lighthouseci/` as a `lighthouse-performance-*` artifact for 7 days.

`pnpm gates:runtime` (`scripts/ci/gates-runtime.ts`) is the local subset.
It builds (or reuses `.next/` with `--skip-build`) and starts a server on `PORT` or a free port.
It runs LHCI on the home URL only (desktop, then mobile) as advisory, beside `tests/a11y` and the `cross-cutting` and `observability-smoke` specs on `chromium` as blocking gates, all within 300 seconds.
Do not disable a gate to merge.
Fix the property (doc 08).

Both desktop and mobile collect `/`, `/cv`, `/summary`, `/privacy`, their `/pt` twins, `/links`, `/links/en` and every design-system page. `__tests__/ci/lighthouse-page-coverage.test.ts` fails when a page file or a sitemap address is missing from either config. The only exceptions are the two catch-all pages that answer 404. Run `pnpm lhci` and `pnpm lhci:mobile` against a production server. Both run `scripts/ci/lighthouse-ci.ts`, which starts the collection again, up to three in total, when Lighthouse reports `NO_NAVSTART` (the trace holds no navigation, so nothing was scored). It logs a warning each time. A low score or a page that does not load fails at once.

### Reused browser steps

On a pull request, `detect-changes` also runs `scripts/ci/reuse-plan.ts`.
A Lighthouse, lab INP, axe or component browser step does not run again when it passed in an earlier run of the same pull request and every file it reads is the same.
The job still ends, and its name says `reused from <commit>`.
The run summary lists each reused step with a link to the run that passed it.

The record is GitHub's own job history.
Each of these job names carries `[base <sha>]`, the base commit of the tested merge.
The planner rebuilds the earlier tree with `git merge-tree` from that base and the run's head, and compares it with the current one.
A step reads every tracked file except `tests/e2e/**/*.ts`, `docs/**/*.md`, `__tests__/` and `scripts/__tests__/`, plus any of those that its code imports.
The fixtures and the stall reporter count as read.
The inputs are `scripts/lib/reuse-inputs.ts`.

Only a step that ran and passed counts.
A skipped, reused or cancelled step is not a pass, and a later failure on the same inputs cancels an earlier pass.
A later failure on a commit that a force push removed cancels it too, because its inputs can no longer be compared.
The runner image is not compared: Lighthouse uses the Chrome installed there, so a pass can outlive an image update until the record expires.

Every step runs when:

- the event is not a pull request, so `main` always runs everything;
- the pull request comes from a fork, or its base is not `main`;
- the branch ever opened a pull request into another base, or a pull request of it changed base;
- the pull request touches `.github/`, `scripts/ci/` or `scripts/lib/`;
- the record is missing, unreadable or older than 72 hours;
- browser test code computes an import, or a helper that no spec imports changed;
- you choose "Re-run all jobs". "Re-run failed jobs" keeps the first plan.

Renaming one of these jobs or steps loses the record, so the step runs.

#### Page specs

The page legs (`e2e-functional` without `-components`) choose spec files, not whole steps.
The choice is made per project, and Playwright shards the chosen files over the same matrix.
The code is `scripts/lib/reuse-specs.ts`.

The record of a project is its newest earlier run that ran the two full steps and whose tree differs from this one only in files the app does not read.
A file runs again when:

- its shard did not pass in that run: failed, cancelled, skipped or missing. The files of that shard are listed with `playwright test --list` on the earlier tree, never taken from the shard number of the new run;
- it, or a file it imports, changed since that run;
- it imports, directly or not, a file that reads through `fs` or `child_process`, and anything changed.

A selected run uses the steps `Run selected page specs` and `Run selected timed page specs`.
Their passes are not a record: the next push compares with the last full run again.
A project with nothing to run still passes: its step `Reuse an earlier page pass` prints `reused from <commit>` and the run link.

A project runs every spec file, besides the cases above, when:

- an app file, a fixture, a config or the lockfile changed;
- any file was deleted or renamed;
- the record used another shard layout;
- a selected run newer than the record failed, because which files it ran is not recorded;
- a newer failure is on a commit that cannot be read;
- a shard cannot be listed, or the selection already holds every spec file.

The file and input rules judge one record. When the newest record cannot be used, an older one may be, and the shards that failed in the newer one are listed on its tree and run too.

Listing needs the dependencies, so `detect-changes` installs them and plans a second time only when a shard did not pass.
The install and the second plan each have one minute. If either fails or runs out, the first plan stands, and each project that needed a listing runs every spec file.
A flaky test in a file the push cannot reach does not run on that push. The full run on `main` still runs it.

### High-risk label

`high-risk-label.yml` runs on `pull_request` (opened, synchronize, reopened).
It lists the PR's changed files through the API, passes them to `scripts/ci/high-risk-paths.ts` as the base commit has it, and adds the `high-risk` label when any file is on the list or removes it once none is.
A renamed file counts under both names.
The label sends review attention to the surfaces with the widest blast radius: `app/api/`, `lib/server/`, `lib/rate-limit/rate-limit.ts`, `lib/redis/redis.ts`, `lib/env.ts` and the other secret and env handling, `.github/workflows/`, `next.config.ts` and `vercel.json`, the dependency manifests, and the ask prompt and its guards (`features/ask/server/`, `features/ask/wire/`).
The full list is `HIGH_RISK_PREFIXES` and `HIGH_RISK_FILES` in `scripts/ci/high-risk-paths.ts`.
The label limits no PR size and blocks no merge, and it is not in `ci-gate`.

The job holds `pull-requests: write` and nothing beyond `contents: read`.
It runs no install, push or deploy, and every event value a script reads goes through `env`.
A fork PR and a Dependabot run get a read-only token, so the job skips them with a notice.
The label is created on first use when the token allows it.
Otherwise the owner creates it once with `gh label create high-risk --color B60205`.
`scripts/__tests__/high-risk-paths.test.ts` holds the list (every entry must exist on disk) and `__tests__/ci/high-risk-label-workflow.test.ts` holds the trigger, the token scope and the pinned actions.

### Weekly rollback rehearsal

`rollback-rehearsal.yml` runs Mondays 06:00 UTC and on manual dispatch.
It checks that `git revert HEAD` still produces a tree that installs, typechecks, passes its tests and builds.
It is read-only toward production: it never pushes, never calls Vercel and holds no Vercel token.
It covers the slow path only, the revert on `main`.
`vercel rollback` and `vercel promote` change production, so no workflow runs them; a person rehearses them by hand. The steps and timings are under "Rollback" in [`review-merge-release.md`](handbook/review-merge-release.md#rollback).

A revert conflict or any failed step fails the `rehearse` job.
The `report` job then opens one issue titled "Rollback rehearsal failed", or comments on the open one, and only that job holds `issues: write`.
`__tests__/ci/rollback-rehearsal-workflow.test.ts` fails if the triggers widen, the top-level token exceeds `contents: read`, a step pushes or touches Vercel, an action is not pinned to a SHA, or the revert, install, typecheck, test and build steps leave that order.

### How AI Eval reports

`ai-eval.yml` has five jobs.

| Job | What it does |
| --- | --- |
| `AI Eval status start` | marks the head commit pending |
| `AI Eval needed?` | decides whether the eval has to run; installs nothing and reads no secret |
| `AI Eval paid run` | pays for the eval; listed as skipped unless the decision asked for it |
| `AI Eval status result` | reads both jobs above and posts the status |
| `AI Eval guard` | takes the check-run name `AI Eval` where no status job reported |

The ruleset of `main` requires the context `AI Eval` from any source.
On a pull request from this repository into `main` it is a commit status on the head commit.
An event is `opened`, `synchronize`, `reopened`, `edited` or `labeled`.
A label event is the one a person sends by adding `ai-eval`.
A run of the content is its newest started marker, and it did not pass when it has no pass marker, because it failed, timed out or was cancelled.

| Case | Paid run | State | Text on the pull request |
| --- | --- | --- | --- |
| any event, before anything is decided | not yet | pending | `Checking this commit` |
| any event, the diff does not touch the LLM path | skipped | success | `Not needed: the diff does not touch the assistant` |
| any event, the content equals the one of the merge base | skipped | success | `Not needed: the assistant content is the same as at the merge base` |
| any event, any label, Dependabot included, the last run passed | skipped | success | `Passed: an earlier eval of this content passed` |
| not a label event, or a Dependabot event, the content never ran | skipped | pending | `Waiting: add the ai-eval label (remove it first if on) to run it, about US$1` |
| `opened` with the label already on, the content never ran | skipped | pending | `Running: the ai-eval label was on at opening, so its paid run follows` |
| not a label event, or a Dependabot event, the last run did not pass | skipped | failure | `Failed: the last eval of this content did not pass. Add ai-eval again to retry, about US$1` |
| label event, the content never ran or its last run did not pass, and the eval passes | runs | success | `Passed: the eval of this content passed` |
| the same, and the eval or a step before it does not pass | runs | failure | `Failed: the eval did not pass. Open the log.` |
| asked to pay, and another run passed since the decision | pays nothing | success | `Passed: an earlier eval of this content passed` |
| asked to pay, and another run did not pass since the decision | pays nothing, fails | failure | `Failed: the last eval of this content did not pass. ...` |
| asked to pay, and the pull request was closed while the job waited | pays nothing | none on a closed pull request | a reopen sends a new event |
| asked to pay, and the paid job was skipped | skipped | failure | `Failed: the paid run was skipped. Re-run all jobs.` |
| the deciding or paying job was cancelled, by a person or by a newer job in the queue | cancelled or skipped | pending | `Cancelled before a verdict. Re-run all jobs.` |
| the deciding job broke, such as a read that failed | skipped | failure | `Failed: a step broke before a verdict. Open the log.` |
| the paid job broke before it reported | failed | failure | `Failed: a step broke before a verdict. Open the log.` |
| a job succeeded without a verdict | any | failure | `Failed: the check gave no verdict. Open the log.` |
| a passing eval, while another open pull request into `main` has the commit | any | pending | `Waiting: another open pull request to main has this commit. ...` |
| a status job cannot read the pull request or the list of open ones | any | pending, job red | `Waiting: could not read ... Re-run all jobs.` |
| the pull request is closed, on another head or into another base by the time of posting | any | none | |
| no status job could write | any | `AI Eval` check run, failure | |
| a fork into `main`, the decision saw the fork and nothing was paid | skipped | `AI Eval` check run, success | |
| a fork into `main`, anything else | any | `AI Eval` check run, failure | |

A status belongs to a commit, and a verdict belongs to one pull request.
So each status job reads the pull request just before it posts, and posts only while it is open on that commit with `main` as its base.
When another open pull request from this repository into `main` has the same head commit, `AI Eval status result` posts a passing eval as pending.
A skip is true for all of them, so it stays success.
Closing one of them sends no event, so the one left stays waiting until a new run: re-run all jobs of its last `AI Eval` run, edit its title, or push a commit.
Re-running a run that the `ai-eval` label started pays again while the content has no pass, whether it re-runs all jobs or the failed ones.
A pending status blocks the merge without a failure.

The deciding job and the paid job share one queue per pull request (`concurrency`), in which [at most one job runs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).
So the markers are never read while a paid run of the pull request is going: an event sent meanwhile waits, and then finds a pass or a run that did not pass.
Two events can still both decide to pay before either has paid.
The paid job reads the markers again in its own turn, so the second one pays nothing and reports what the first one found.
It needs that second read in any case, because `Re-run failed jobs` keeps the old decision.
GitHub keeps one pending job per queue, so a newer job cancels a pending one, a paid job included.
The status is then pending or says what the newer run found, never success for a run that did not happen.
The status jobs are outside the queue, so a new event marks the commit pending at once.

When neither status job can write, `AI Eval guard` takes the name `AI Eval` and fails, and the commit stays blocked until a new commit.
The status jobs hold `statuses: write` and run no checkout, action or pull request code, and no other job of any workflow may write a status or a check run (`__tests__/ci/workflow-permissions.test.ts`).
A Dependabot run gets that scope from the `permissions` key.

A fork gets a read-only token, so it cannot post a status.
There the guard job is the check run named `AI Eval`, on a pull request into `main` only; everywhere else that job is named `AI Eval guard` and is not required.
It is the one job with a computed name, and it runs on every event: a job skipped by its `if` does not evaluate its name.
GitHub requires both when a check run and a status share a required name ([troubleshooting required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks)).
So a head commit that already holds an `AI Eval` check run with a failure stays blocked until a new commit.

## The PR lifecycle

```
commit (scope blocks) -> (read the diff before opening the PR)
  -> record focused checks -> gh pr create (fill the template)
  -> review the pull request (answer every finding, rebase before each push)
  -> merge once CI is green and the base is contained
```

Large features use an **integration branch + sub-PRs** (`feat/<feature>` ← `feat/<feature>-<part>`) to group independently reviewable changes. See `AGENTS.md` "Git and pull requests".

## Releases & deployment

- **Platform:** Vercel (Fluid Compute, Node runtime) end-to-end. Push to `main` (via PR) deploys.
- **Cron:** schedules are in `vercel.json`.
- **Post-deploy:** `smoke.yml` verifies the production deployment (healthz, deployed commit, status freshness, headers, liveness, 404 pages) and keeps one issue open while a check fails or finds degraded data; its `indexnow` job then tells IndexNow which sitemap URLs changed (never fails the run).
- **Emergency rollback:** `vercel rollback <previous-url>` restores the site, a revert pull request fixes `main`, and `vercel promote <new-url>` turns the automatic promotion back on. Until a deployment is promoted, new merges do not go live. The steps are under "Rollback" in [`review-merge-release.md`](handbook/review-merge-release.md#rollback).
- **Rollback rehearsal:** `rollback-rehearsal.yml` proves that the latest commit can be reverted. See "Weekly rollback rehearsal" under CI/CD.

## Dependency hygiene

Nine surfaces guard the dependency graph. Each answers one question.

### The nine surfaces

| # | Surface | Question it answers | Where it lives | When it runs |
| - | ------- | ------------------- | -------------- | ------------ |
| 1 | Lockfile | Is this install exactly what was reviewed? | `pnpm-lock.yaml`, `pnpm install --frozen-lockfile` in `.github/actions/setup/action.yml` | Every CI install; a drifted lockfile fails the install |
| 2 | Release-age gate | Is every resolved version old enough to have been noticed if it was malicious? | `minimumReleaseAge` in `pnpm-workspace.yaml` (10080 minutes, seven days) | Every resolving install |
| 3 | Pinning gate | Does each manifest range follow the pin policy? | `pnpm check:dep-pinning` (`scripts/gates/check-dep-pinning.ts`) | `quality-fast` job and `pnpm verify` |
| 4 | Vetting file | Does every direct dependency have a stated purpose, a recorded license that matches the installed one and no unexplained install script? | `dependency-vetting.json`, `pnpm check:dependency-vetting` | `quality-fast` job and `pnpm verify` |
| 5 | Audit | Does the lockfile contain a known vulnerability of moderate severity or higher? | `pnpm audit --audit-level=moderate` in `ci.yml` | `unit` job, on every push and on pull requests that change the lockfile |
| 6 | Publish trust | Did a pinned version lose the publish evidence that an earlier one had? | `pnpm check:lockfile-trust` (`scripts/gates/check-lockfile-trust.ts`), needs network | `unit` job, on every push and on pull requests that change the lockfile |
| 7 | Dependency review | Does this pull request add a high-severity or denied-license package? | `dependency-review` job in `ci.yml` (`fail-on-severity: high`, GPL and AGPL denied) | Pull requests only |
| 8 | Dependabot | Does a dependency or action have a vulnerability that a newer version fixes? | `.github/dependabot.yml`: `open-pull-requests-limit: 0`, so no version update pull requests; security updates go in the `security` group. The owner bumps versions with `pnpm up --latest` | When an advisory has a fix, if the repository settings allow security updates |
| 9 | Tool pins | Are the binaries no package manager tracks (gitleaks, semgrep) still current? | `pnpm check:tool-pins`, `.github/workflows/tool-pins.yml` | Weekly; a stale pin is a nudge and blocks no pull request |

### How the surfaces fit

The release-age gate refuses a version younger than seven days.
When every version in a range is that young, resolution fails, and so does a bump or a Dependabot security update that needs it.
CI installs frozen and never resolves, so the weekly `.github/workflows/lockfile-resolution-probe.yml` run is the only report of that block.

Adding a direct dependency touches three surfaces at once: the manifest range must pass the pinning gate (3), the package needs a purpose and license entry (4), and the lockfile changes (1, then 5, 6 and 7 on the pull request).

### The publish-trust check

`trustPolicy: no-downgrade` in `pnpm-workspace.yaml` acts only while pnpm resolves a version.
A frozen install takes what the lockfile pins, so a hand edit or a bot can pin a version that a resolve would refuse.

`pnpm check:lockfile-trust [--base <ref>] [--all]` reads the full packument of each package from `registry.npmjs.org` and applies the rule of the pinned pnpm:

- Evidence ranks trusted publisher above provenance attestation above none.
- A version fails when a version published earlier, by date and not by number, has stronger evidence.
- A stable version ignores earlier prereleases. A prerelease counts them.
- `trustPolicyExclude` and `trustPolicyIgnoreAfter` apply as pnpm applies them.

It checks the `name@version` entries that are new against the merge base with `origin/main`, against `--base <ref>`, or all of them with `--all`.
When `--base` is a full commit hash that the clone does not have, as after a history rewrite, it checks all of them.
It needs network and sends the package name only.
Exit 0 means trusted, 1 a downgrade, 3 not checked: no network, a registry error, unreadable metadata, or an entry that does not resolve from the public registry.
Run it again after a pnpm upgrade changes the rule.

Fix a failing surface at its cause. Do not lower the release age, widen a range, change a recorded license without review, or drop an audit level to get a green run.

### Updating dependencies

1. Bump with `pnpm up`, naming the packages. Dependabot opens no pull request, so the owner does this. Leave `zod` out of `pnpm up --latest`: it is held.
2. `pnpm check:dep-pinning` wants a `^` range by default and a `~` range for the packages in `TILDE_REQUIRED` (`scripts/gates/check-dep-pinning.ts`). The `overrides` entries of `pnpm-workspace.yaml` need a `^` or `~` range too.
3. A new direct dependency needs a `purpose` and a `license` in `dependency-vetting.json`, and the license must equal the installed one. A package with an install script gets `true` (run it) or `false` (refuse it) under `allowBuilds` in `pnpm-workspace.yaml`. A removed dependency loses its entry.
4. Run `pnpm install --frozen-lockfile` after the change (lesson 30 in `docs/handbook/lessons.md`).
5. A Next bump follows [Upgrading Next](#upgrading-next).
6. Run `pnpm check:dep-pinning`, `pnpm check:dependency-vetting`, `pnpm check:lockfile-trust` and `pnpm audit --audit-level=moderate`.

### Upgrading Next

Do the steps in order, in one pull request. Do not run `next upgrade`, `next upgrade --agent` or the `upgrade` and `agents-md` codemods: they choose versions by their own rules or rewrite files that tests hold.

1. **Age.** Read the publish date with `npm view next time --json`. The release must be at least 7 days old (`minimumReleaseAge` in `pnpm-workspace.yaml`). Only a security fix may come earlier: add the exact versions to `minimumReleaseAgeExclude` with a removal date and record why in `docs/decisions/` ([ADR 0020](adr/0020-dependency-intake.md)). No date, no upgrade.
2. **Baseline.** Note the client total and the per-route table that the `build` job printed on the last `main` run.
3. **Drop the old patch.** Delete the `next@<old>` entry of `patchedDependencies` in `pnpm-workspace.yaml` and its file in `patches/`. With the old entry in place pnpm stops with `ERR_PNPM_UNUSED_PATCH`.
4. **Bump.** `pnpm up next@~<new> @next/mdx@~<new>`. Keep the `~` ranges. Bump `react`, `react-dom` and their types only when the version guide asks. Prove with `pnpm check:dep-pinning`.
5. **Read the new docs.** In `node_modules/next/dist/docs/app/guides/upgrading/`, read `codemods.md` and the `version-N.md` of every major crossed, including its browser and Node requirements. Run only the codemods that apply, at the target version: `pnpm dlx @next/codemod@<new> <codemod> <path>`, once for each folder that holds affected code. A codemod that reports `0 ok` may have the wrong path: check the file count. Review the diff.
6. **Patch again.** `pnpm patch next@<new>`, empty `dist/build/polyfills/polyfill-module.js` and `dist/build/polyfills/polyfill-nomodule.js` in the folder it prints, run `pnpm next:client-router <folder>`, then `pnpm patch-commit <folder>`. The script stops when a function it copies is gone. Prove with `pnpm test scripts/__tests__/next-polyfill-patch.test.ts scripts/__tests__/next-client-router.test.ts scripts/__tests__/next-client-router-sources.test.ts`: the last one names each replaced module whose source changed, to be read against the script before its fingerprint is updated, then with the error and history journeys in a browser. Measure the framework floor again with an empty app that carries the same patch. The browser floor does not change with the bump.
7. **Agent block.** Run `pnpm test __tests__/meta/ai-config.test.ts`. If it fails on the Next.js rules, delete the `nextjs-agent-rules` block of `AGENTS.md`, run `node -e "require('next/dist/server/lib/generate-agent-files').writeAgentFiles(process.cwd())"` and review the diff.
8. **Flags.** Check `next.config.ts` against the new docs: `cacheComponents`, `partialPrefetching`, `experimental.agentFeedback`, `experimental.turbopackMinifyBeforeChunking`, `experimental.turbopackCjsTreeShaking`, `experimental.turbopackChunking.minChunkSize` and `experimental.turbopackCrossModuleConstants`. Next 17 removes `partialPrefetching`; a route that needs the old behaviour takes `export const prefetch = 'force-disabled'` (entry of 2026-11-14 in `docs/decisions/2026-11.md`). Check the `ensureStatic` and `unstable_rethrow` uses in `app/` the same way. Prove with `pnpm test __tests__/next-config-flags.test.ts __tests__/next-config-prefetch.test.ts`.
9. **Measure.** Run `pnpm typecheck`, `pnpm check` and `pnpm test`, then `pnpm build && pnpm bundle-check && pnpm route-js-check` and compare with step 2. Build and measure once more with the minification flag inverted, and keep the smaller result. If `route-js-check` says `FRAMEWORK_FLOOR_KB` is stale, measure it again and change it together with `MAX_ROUTE_TOTAL_KB` ([ADR 0014](adr/0014-performance-budgets.md)). A budget does not go up without a new record. `pnpm check:route-table` and `pnpm check:baseline-docs` fail on stale generated files: run `pnpm baseline:docs` and review. Read the CSP guide of the new version for the trigger of [ADR 0016](adr/0016-content-security-policy.md) (SRI that covers inline scripts).
10. **Roll back.** Revert the pull request: it restores the range, the lockfile, the patch and its key, `AGENTS.md` and the config together. Then run `pnpm install --frozen-lockfile`.

The pull request checks cover route shapes, client boundaries, the CSP and navigation.

## Refresh the Measured data now

The home is static and serves the Measured data from cache, so a Redis write alone does not change the page. The daily cron (`/api/psi-refresh` at 03:00 UTC) refreshes Lighthouse/PSI. To refresh at any moment:

```bash
gh workflow run measured-refresh.yml -f target=all   # psi + ask metrics
gh workflow run measured-refresh.yml -f target=psi   # run Lighthouse/PSI, write Redis, show it now
gh workflow run measured-refresh.yml -f target=ask   # show the ask-eval metrics a finished eval published
gh run watch                                         # follow the run
```

- `psi` runs `GET /api/psi-refresh`, which fetches both strategies, writes Upstash Redis and marks the `measured:psi-scores` tag stale with the `max` profile (stale-while-revalidate, so no visit waits).
- `ask` runs `POST /api/measured-revalidate?target=ask`, which only marks the `measured:ask-eval` tag stale.
  It reads and writes no Redis, because the eval already wrote `ask:eval:latest`.
  `ask-eval.yml` makes this call itself from its `revalidate-home` job after it publishes on `main`, so run `ask` by hand only for an eval published some other way.
- `all` runs `psi-refresh`, then `POST /api/measured-revalidate?target=all`, and fails the job when either call fails.
- One owner step: add a repository secret `CRON_SECRET` equal to the value Vercel holds (`gh secret set CRON_SECRET`, then paste the value). Without it `measured-refresh.yml` fails closed and `ask-eval.yml` skips the call with a notice.
- Alternative with no GitHub secret: in the Vercel dashboard, open the project, Settings, Cron Jobs, and use Run on `/api/psi-refresh`. Vercel sends the `CRON_SECRET` bearer itself. That route covers `psi` only; the `ask` tag has no cron path, so use the workflow for it.
- The page updates on the next visit after the call: the old copy is served once while the new one renders, then every visit gets the new one.

## Refresh the pull request snapshot now

The city shows the pull requests the owner wrote in public repositories, his own and those of other owners: each one merged in the year to the end of `until` in America/Sao_Paulo, and each one still open that was opened by then. `until` is the day before the run, and `since`, the first day, is the day after the same date one year earlier. It leaves out every private or internal repository, checked on each record, and the pull requests a bot opened. If a repository name fails the publication checks, the city excludes its pull requests. A withheld title alone leaves the pull request in the city.

The site reads the Redis key `city:snapshot`, which holds the last published snapshot and the one before it. The publisher drops the previous edition if its repository names or titles fail the current publication rules. A published day must have ended in São Paulo. The site uses the committed `public/city.json` when Redis is unreachable, the key is missing or the current edition is invalid or older than the file. It also prefers the file when the published copy matches it in every field except for a missing line count. The page revalidates on demand after an hour, or after a minute while it serves the file. The canvas asks `/api/city/{version}` for the exact snapshot the page was rendered with, so the text and the picture never mix two days.

The public snapshot contains `since`, `until`, `repos`, `checks`, `items` and `additions`. The line counts cover every merged pull request in the snapshot, across repositories. Each pull request counts once, even if it appears in two searches. The page subtracts `additions` from the sum of their diff sizes to get lines removed. Editions without `additions` show the combined number of lines changed.

The reader rejects extra fields, merges outside the year and open pull requests created after `until`. Older open pull requests stay visible. The search runs one query per calendar month, and a month with 1,000 results or more fails the run, because a search returns no more than that.

A run fails, and writes nothing, when a page of the search is missing, when the answer carries errors, when a repository whose merged records ran checks reads none while those records are still listed, or when a merged record is gone while its repository is still public. The run shows red in the Actions tab and the site keeps the last snapshot. When the Redis key is empty or invalid, the same checks use `public/city.json` as the reference. After verifying the loss, use `accept_missing` to allow missing merged records or lost check counts. This option discards the previous snapshot even on a second run the same day.

```bash
pnpm generate:github-city              # rewrite public/city.json, to yesterday
pnpm generate:github-city 2027-03-15   # rewrite it to any day up to yesterday
pnpm publish:github-city               # write city:snapshot; needs EVAL_PUBLISH=1 and the Redis credentials
```

Both need a signed-in `gh` (or `GH_TOKEN`). The workflow uses the publish secrets of the ask evaluation. The generator keeps the Redis credentials out of the `gh` process. The Redis ACL user behind them, `eval-publisher`, has the keys `ask:eval:latest`, `agent-eval:latest` and `city:snapshot` and the commands `-@all +get +set`. To run it in GitHub, open the Actions tab, select "GitHub City Refresh", choose `main` and click "Run workflow". The job skips other branches. GitHub turns the schedule of a public repository off after 60 days without activity. Enable it again from the Actions tab.

The refresh is scheduled for 00:10 in São Paulo. GitHub can start it late. The first request after the revalidation interval can still see the cached edition while the next one renders. A browser can reuse a cached response for the same version. Republishing changed records on the same day gives them a new URL.

A run that fails sends the workflow failure mail of GitHub, and a run that never starts sends nothing. So `/api/contact-retry` also reads the age of the published snapshot at 04:00 and 16:00 UTC and mails the owner, with Resend, when the last day in it ended more than 36 hours ago or the value cannot be read. An empty key is measured against the last day of `public/city.json`, so a first publish that never succeeds is noticed. One missed day is mailed at 16:00 UTC of that day, and there is at most one mail for each UTC day until a snapshot arrives. An unreachable Redis is only logged, and a run that spent its time on contact messages leaves the check to the next one.

A renamed or transferred repository is followed to its new name: its records are looked for under that name, and the value of the day before, which holds the old one, is dropped. When a repository turns private the next refresh leaves it out of the published value and drops the value of the day before. The committed `public/city.json` still lists it until it is written again: run `pnpm generate:github-city`, commit the file and merge it.

A refresh also fails if the search finds no records, a date is unreadable or the file exceeds its size limit. An unchanged list is written again with the new day. Removing a snapshot from Redis cannot revoke copies already cached by browsers or intermediaries. The versioned data URL allows caching for one year.

The generator strips a leading type and scope, trims whitespace and capitalizes the first character. For example, `feat(map): add labels` becomes `Add labels`. A title becomes `null` if it is empty, names the confidential client, carries a work number, names internal tooling or uses a script the rules cannot read. To stay under 20 KB gzip, the generator also drops the oldest merged titles ten at a time. The buildings and counts stay. A repository whose name fails the same rules is left out with its records. A long dash in a title becomes a comma, or a hyphen in a range.

## Debugging

| Symptom                    | Where to look                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `/api/healthz` 503         | Redis did not answer the ping; check the Upstash dashboard |
| `/api/status` `stale: true` | `meta:psi-last-run` missing or older than 25h, or a desktop or mobile score record missing, malformed or older than 25h; check `/api/psi-refresh` and the per-strategy `psiScores` |
| `/api/ask` returns 503     | `ASK_ENABLED` set to anything but `true` or unset, a spent month or day spend budget, or Redis down                      |
| `/api/ask` stream cuts off | 12s stall limit, 30s request deadline, Layer-1 egress guard or provider failure (`STREAM_ERR_SENTINEL`)           |
| Push blocked               | inspect the main-target guard, branch name or whitespace error in `.husky/pre-push` |
| CLS / visual regression    | regenerate the visual baselines via the `visual-baseline-regen` skill                         |
| Client error in prod       | it was POSTed to `/api/log` (`err:{release}:{date}:{fingerprint}`, 7-day TTL; repeats of one fingerprint keep that first record, replace `errlast:{release}:{date}:{fingerprint}` and bump `errn:{release}:{date}:{fingerprint}`) by `error-bridge.client.ts`  |
| Contact message stuck      | `contact:outbox` holds ids waiting for the `/api/contact-retry` cron (04:00 and 16:00 UTC); a 202 `queued` response put it there |
| City snapshot stale mail   | the `GitHub City Refresh` runs in the Actions tab: a failed run, a schedule GitHub turned off, or no run that day. Run it by hand |
| Contact message given up   | `contactGiveUps` in `/api/status` is above 0: after a failed attempt, the retry job found the 24-hour window or the attempt limit exhausted. The ID stays in `contact:outbox:gave-up` for up to 90 days after that decision. The message at `contact:msg:<id>` expires 90 days after the write. Answer the person, then clear the id with the [runbook](./handbook/review-merge-release.md#clearing-a-given-up-contact-message) |
| Scheduled job stopped      | In `/api/status`, `overdue: true` means a job is late. A job with `overdue: null` has no valid run record. If `jobs` itself is `null`, check the Redis read. Check cron runs in Vercel and, for `error-digest`, check `RESEND_API_KEY`. A digest that fails to send records no run |
| A gated job skipped on a PR | `detect-changes` found no path in its list; read `scripts/ci/detect-changes-paths.ts` |
| `ask:eval` red in CI       | the gate failure code printed by the run (`evals/ask/ask-grading.ts`); the artifact `ask-eval-result` (`ask-eval-result-manual` from `ask-eval.yml`) holds every graded item |

`APP_PATHS`, `UI_PATHS`, `CONTACT_PATHS` and `AI_PATHS` in `scripts/ci/detect-changes-paths.ts` hold the current CI path filters.
Every git-tracked file must be in a path list, `IGNORED_PATHS` or `NO_JOB_PATTERNS`, or `check:detect-changes-paths` fails.
`AI_PATHS` is computed from the import closure of the ask route and the eval runner, so an imported module cannot be missed.
