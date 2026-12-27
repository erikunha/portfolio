# Constraints and Known Limits

> Constraints and maintenance risks visible in the implementation.

## The ask route has a separate request pipeline

`/api/ask` runs its own pipeline (`features/ask/server/preflight.ts`, then `features/ask/server/stream.ts`) so it can return a plain-text stream.
It reuses the cross-site check, the bounded body reader and the hashed client key.
It calls the rate limiter, parses and validates by itself, and answers pre-stream failures as `{ error: string }` instead of the `{ ok, requestId, error }` envelope. A body the bounded reader refuses is the exception and gets the envelope.
`defineHandler` runs the same stages for contact, log and vitals operations.
Several other routes also use bespoke handlers, including cron, health, profile and MCP endpoints.

Changes to request validation or rate-limit behavior need comparison across the applicable handlers. A change to `defineHandler` does not reach the ask route.

## The kill switch accepts one on value

`/api/ask` serves requests only when `ASK_ENABLED`, trimmed and lower-cased, is `true`, or when it is unset or blank.
Every other value answers 503 before any limiter runs.
`false`, `0`, `off`, `no` and `disabled` do so silently.
Any other value (`yes`, `1`, `on`, `enabled`, a misspelling) also logs one `ask kill switch value not recognized, refusing` warning per refused request.
A deployment that sets `ASK_ENABLED=yes` is therefore off until the value is changed to `true`.
`features/ask/server/preflight.test.ts` and `app/api/ask/killswitch-behavioral.test.ts` hold the on value, the unset case and the unknown values.

## Clients without an address share one rate-limit bucket on purpose

`getClientIp` (`lib/server/client-ip.ts`) reads only `x-vercel-forwarded-for` on a deployment (`VERCEL=1` or a production `NODE_ENV`). Elsewhere it reads `x-vercel-forwarded-for`, then `x-real-ip`, then the first `x-forwarded-for` entry.
It skips a value that is not an IP address and falls back to `unknown`.
`clientRateLimitKey` hashes it like any address, so every request with no valid header shares one salted identifier and one allowance per limiter.
On Vercel the platform headers are always set, so production clients never reach the fallback.
The cases that do are local development and an MCP request delivered over an in-memory transport.
There `ask_erik` shares the ask allowance of eight requests per hour and 20 per UTC day (`rl:ask`, `rl:ask:day`), and the same spend budget.

The sharing is kept because nothing tells such clients apart.
A bucket per request would let a caller who leaves out or garbles the headers skip every limiter, with only the spend budget left as a bound.
A bucket derived from another header (the user agent, say) is as easy to rotate.
The shared bucket fails closed.
The cost is that one noisy caller in those contexts throttles the others.
`lib/server/client-ip.bucket.test.ts` holds that missing, garbled and literal `unknown` values give one hashed identifier, apart from every real client.

## The Content Security Policy allows inline scripts and styles

The `headers()` in `next.config.ts` set `script-src 'self' 'unsafe-inline'` and `style-src 'self' 'unsafe-inline'`.
A nonce would break the inline flight scripts of the statically generated pages, so the policy cannot block an injected inline script.
Output escaping covers that gap.
Pages render text through React, the only `dangerouslySetInnerHTML` is the build-time scroll and motion bootstrap in `RootShell`, and JSON-LD values go through `serializeJsonLd`.
The policy still blocks framing, plugins, foreign form targets, any script source other than the site, any font source other than the site and `data:`, and any connect source other than the site and the Vercel analytics host.

The limit, stated exactly: inline `<script>` elements, inline event-handler attributes, `<style>` elements and `style=` attributes are all still allowed.
`'unsafe-inline'` has to stay on `script-src` because Next 16.5 emits unhashed inline flight scripts, and a nonce or hash in `script-src` makes browsers ignore `'unsafe-inline'` and block every one of them.
The site itself has no inline handler attribute and no app-owned `<style>` element.
It has `style=` attributes with computed values, the `next/image` `color: transparent` and the `rehype-pretty-code` token colours.
The report-only probe tests `script-src-attr 'none'`, `style-src-elem 'self'` and `style-src-attr 'unsafe-inline'`.
Phase 2 enforces the first two once a production window of reports shows none from the site's own pages; it closes injected handler attributes and injected `<style>` elements, and still allows an injected `<script>` element and an injected `style=` attribute.

## PSI health depends on a daily refresh

`vercel.json` schedules `/api/psi-refresh` once daily.
`/api/status` reports `stale: true` when the `meta:psi-last-run` timestamp is absent or older than 25 hours.
It also reports `stale: true` when either `lh:scores:desktop` or `lh:scores:mobile` is missing, malformed or fetched more than 25 hours ago.
The response carries `psiScores` with one boolean per strategy.
The refresh handler writes the timestamp when at least one strategy succeeds.
A partial score failure still returns 500 and leaves the timestamp fresh.
The response turns stale once the failed strategy's record expires, 25 hours after its last good fetch.
Failure of both strategies leaves the timestamp unchanged.

The last-good copies (`lh:scores:last-good:<strategy>`) are not counted, because they outlive the window by design.

## The mixer ships both variants to every visitor

The home is static, so the mixer cannot be picked per request: both variants are in the HTML and CSS shows the phone mix under `(pointer: coarse)` below 48rem.
The hidden variant still costs HTML bytes, and the desktop islands hydrate on a phone that never shows them.
A touch tablet or a phone in landscape at 768px or wider gets the desktop table.
`tests/e2e/layout/mixer-mobile.spec.ts` holds the selection per viewport and `tests/e2e/layout/module-estimate-drift.spec.ts` holds the `#sec-guitar` estimate for both pointers at every width.

## The Measured blocks can be a day old

`AiMetricsData` and `PerfData` are read while the page renders and kept for a day after a good read.
A new ask eval appears when the `revalidate-home` job of `ask-eval.yml` calls `POST /api/measured-revalidate` after it publishes on `main`, or at the next revalidation if that call fails (`evals/ask/run-evaluation.ts` itself writes Redis and calls nothing); the PSI cron marks its tag stale, served at once while it refreshes.
The ask stale label and the Lighthouse stale age are computed when the page renders, so they can lag by up to a day.
The ask error box has no retry link.
The minutes cache life retries a failed read.

## Review and quality checks differ in how they run

Git hooks and CI run deterministic checks on every change. `claude-review.yml` runs only on a `/claude-review` comment from an owner, member or collaborator, and it is never a merge requirement. Nothing in CI reads the review threads. Plan review is a convention in `AGENTS.md`, and API review follows `.claude/rules/api-boundary.md`.

Mutation testing runs on pull requests and weekly. The paid AI evaluation runs only on request.

- Pull requests that change files outside Markdown and `docs/` run Stryker's initial test suite and score the selected changed sources. A manual `changed` run uses `origin/main` as its base. Weekly and manual `full` runs mutate the configured sources in 16 shards, and a guard fails the run that ends without a merged score or under `thresholds.break`. The separate CI canary requires a test assertion to kill a mutant in its target file. The Stryker score counts both kills and timeouts.
- The paid eval lives in `ai-eval.yml`, not `ci.yml`. See [06](./06-ai-development.md#evaluation-tools). It pays only when the `ai-eval` label is added. No schedule runs it; a manual dispatch of `ask-eval.yml` runs the eval on `main`.

## Performance and visual coverage differs by surface

The per-route JS checker evaluates every route in the build's route manifest.
Both Lighthouse configurations collect `/`, `/cv`, `/summary`, `/privacy`, their `/pt` twins, `/links`, `/links/en` and every design-system page.
Both disable the INP assertion, because navigation-mode Lighthouse cannot interact; INP is held by the lab guard `tests/inp/inp.spec.ts` (doc 08), which covers the shell input, MOTION toggle, section menu, contact fields and mixer knob on the home page only.

The home and design-system performance gates therefore do not establish latency or visual performance on every route.
Use the functional tests and route-specific measurements for those claims.
Screenshot baselines exist for the home sections and for `/cv`, `/summary`, `/links/en` and the `/pt` hero in `tests/visual/visual.spec.ts` (darwin and linux).
The design-system component screenshots in `tests/e2e/layout/design-system-components.spec.ts` have darwin and linux baselines, and the `e2e-visual-chromium` job compares the linux ones.

## Stream responsiveness can exceed its bound on a loaded runner

`tests/e2e/journeys/shell-stream-responsiveness.spec.ts` holds key to frame and event timing under 200 ms while an answer streams, in one worker with nothing beside it (`@timing`).
WebKit desktop at 1x CPU has read 224 ms and 232 ms of event duration in hosted CI, and fails some repeats in a 2 CPU container.
In the attempt that read 224 ms, the slowest key reached its frame in 130 ms.
The longer event was therefore one the key probe does not time, such as a key release, or time spent after the frame callback.
A third reading, exactly 200 ms, was the release of Escape, with 1 ms of processing, in a hosted job that ran about 1.31 times slower than earlier ones.
The cause is not proven: a slow runner and a busy second worker both fit, and in 60 runs of a local container a second spec cost more than having one processor. WebKit may have no long task observer.
The summary names the slowest event, its input delay, its processing time and the time the spec asked for its last frames.

## The mutation score reads low for constants made while a file loads

Stryker turns a mutant on after the test file has imported its module, so a regular expression at the top of a file keeps its original value in the tests that import it statically.
Such a mutant counts as survived when another test happens to import the module while it runs.
A `*.load.test.ts` file fixes the reading for one module: its single test loads the module with `await import` and walks the whole table, and the file never imports that module statically.
On 2026-12-23, local runs of the pull request part job, limited to related tests, scored these four files:

| File | Before | With its load test |
| --- | --- | --- |
| `features/ask/server/redact-pii.ts` | 50.6% | 91.8% |
| `lib/errors/error-fingerprint.ts` | 44.1% | 96.6% |
| `lib/log/report-origin.ts` | 52.8% | 97.2% |
| `lib/hiring-profile.ts` | 19.5% | 99.2% |

The `redact-pii.ts` runs were also limited to its own tests and two route tests.
Another file with such constants and no load test can still read low, and turn the pull request job red with no weak test behind it.
The full run of 2026-12-24 ([run 51559063139](https://github.com/erikunha/portfolio/actions/runs/51559063139), which includes the load tests) scored the four files as in the last column, and 89.1% over all 169 files it mutated.

## The drawer exit spec once saw no slide

`tests/e2e/journeys/drawer-dialog.spec.ts` once read a slide of 0 ms on hosted WebKit desktop at phone size, and passed on retry.
Either the drawer closed without its exit transition, or the sampler did not see it.
The cause is unknown: with the main thread held for 600 ms after the key, and with eight frames of 350 ms each, macOS WebKit passed every repeat.
The spec looks for the transition when the drawer starts to leave, not only on a timer, and a failure prints the positions and state changes it saw.

## The crashed island spec saw a late reload once

`tests/e2e/journeys/error-states.spec.ts` once missed the fallback on mobile Chromium and passed on retry.
The page snapshot showed a session uptime of zero with the scroll position already restored, after a wait of 5 s.
That reads as a reload that happened after the spec had scrolled, although the app reloads at most once for a failed chunk.
At the time of the sighting it reloaded 4 s after any chunk failure.
It now reloads only when a `HEAD` request for the chunk answers 404 or 410, as soon as that answer arrives.
The cause is unknown.
The spec fails if its second document load left no recovery stamp, and it attaches the time of each document request.

## The table of contents checker has an unexplained WebKit failure

`tests/e2e/contracts/design-system-toc-targets.spec.ts` has failed on macOS WebKit desktop with no assertion or trace kept.
The cause is unknown.
The spec tests the checker itself and runs on Chromium only.
`tests/e2e/contracts/design-system-route-reads.spec.ts` runs the same checker on every design-system route in all four browser projects.

## The phone mixer spec failed once on Linux WebKit

`tests/e2e/layout/mixer-mobile.spec.ts` failed once on Linux WebKit mobile and passed on the repeat.
No assertion, trace or hosted CI log of the failure is recorded.
The cause is unknown.

For component boundaries, read [04-components-and-state.md](./04-components-and-state.md). For active checks and commands, read [07-workflows.md](./07-workflows.md).
