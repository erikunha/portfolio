# Constraints and Known Limits

> Constraints and maintenance risks visible in the implementation.

## The ask route has a separate request pipeline

`/api/ask` runs its own pipeline (`lib/ask/preflight.ts`, then `lib/ask/stream.ts`) so it can return a plain-text stream.
It reuses the cross-site check, the bounded body reader and the hashed client key.
It calls the rate limiter, parses and validates by itself, and answers pre-stream failures as `{ error: string }` instead of the `{ ok, requestId, error }` envelope.
`defineHandler` runs the same stages for contact and log operations.
Several other routes also use bespoke handlers, including cron, health, profile and MCP endpoints.

Changes to request validation or rate-limit behavior need comparison across the applicable handlers. A change to `defineHandler` does not reach the ask route.

## The kill switch is an off-list

`/api/ask` answers 503 only when `ASK_ENABLED`, trimmed and lower-cased, is `false`, `0`, `off`, `no` or `disabled`.
Unset or any other value leaves the route on, so a misspelled value does not stop spending.
`__tests__/ask/ask-killswitch-behavioral.test.ts` holds the accepted keywords and that an unset value leaves the route on; nothing in the code or the tests rejects or warns on an unknown value.

## Clients without an address share one rate-limit bucket

`getClientIp` (`lib/server/client-ip.ts`) reads `x-vercel-forwarded-for`, then `x-real-ip`, then the first `x-forwarded-for` entry.
It skips a value that is not an IP address and falls back to `unknown`.
Every request with no valid header shares that one bucket.
On Vercel the platform headers are always set.
The fallback is reached in local development and by an MCP request delivered over an in-memory transport.
There `ask_erik` shares the `rl:ask` allowance of eight requests per hour and the same spend budget.

## The Content Security Policy allows inline scripts and styles

The `headers()` in `next.config.ts` set `script-src 'self' 'unsafe-inline'` and `style-src 'self' 'unsafe-inline'`.
A nonce would break the inline flight scripts of the statically generated pages, so the policy cannot block an injected inline script.
Output escaping covers that gap.
Pages render text through React, the only `dangerouslySetInnerHTML` is the build-time motion bootstrap in `RootShell`, and JSON-LD values go through `serializeJsonLd`.
The policy still blocks framing, plugins, foreign form targets and any script, font or connect source other than the site and the two Vercel analytics hosts.

The limit, stated exactly: inline `<script>` elements, inline event-handler attributes, `<style>` elements and `style=` attributes are all still allowed.
`'unsafe-inline'` has to stay on `script-src` because Next 16.5 emits unhashed inline flight scripts, and a nonce or hash in `script-src` makes browsers ignore `'unsafe-inline'` and block every one of them.
The site itself has no inline handler attribute and no app-owned `<style>` element.
It has about 45 `style=` attributes with computed values, the `next/image` `color: transparent` and the `rehype-pretty-code` token colours.
The report-only probe tests `script-src-attr 'none'`, `style-src-elem 'self'` and `style-src-attr 'unsafe-inline'` (phase 1, 2026-12-13).
Phase 2 enforces the first two once a production window of reports shows none from the site's own pages; it closes injected handler attributes and injected `<style>` elements, and still allows an injected `<script>` element and an injected `style=` attribute.

## PSI health depends on a daily refresh

`vercel.json` schedules `/api/psi-refresh` once daily.
`/api/status` uses the `meta:psi-last-run` timestamp and reports `stale: true` when it is absent or older than 25 hours.
The refresh handler writes that timestamp when at least one strategy succeeds.
A partial score failure still returns 500; failure of both strategies leaves the timestamp unchanged.

A fresh health response describes the refresh timestamp only. It does not show that both PSI strategies returned usable scores. Inspect the cached score records when a metric is missing.

## The mixer ships both variants to every visitor

The home is static, so the mixer cannot be picked per request: both variants are in the HTML and CSS shows the phone mix under `(pointer: coarse)` below 48rem.
The hidden variant still costs HTML bytes, and the desktop islands hydrate on a phone that never shows them.
A touch tablet or a phone in landscape at 768px or wider gets the desktop table.
`tests/e2e/mixer-mobile.spec.ts` holds the selection per viewport and `tests/e2e/module-estimate-drift.spec.ts` holds the `#sec-guitar` estimate for both pointers at every width.

## The Measured blocks can be a day old

`AiMetricsData` and `PerfData` are read while the page renders and kept for a day after a good read.
A new ask eval appears when the `revalidate-home` job of `ask-eval.yml` calls `POST /api/measured-revalidate` after it publishes on `main`, or at the next revalidation if that call fails (`scripts/eval/ask-eval.ts` itself writes Redis and calls nothing); the PSI cron marks its tag stale, served at once while it refreshes.
The ask stale label and the Lighthouse stale age are computed when the page renders, so they can lag by up to a day.
The ask error box has no retry link.
The minutes cache life retries a failed read.

## Review and quality checks differ in how they run

Git hooks and CI run deterministic checks on every change. `claude-review.yml` runs only on a `/claude-review` comment from an owner, member or collaborator, and it is never a merge requirement. Nothing in CI reads the review threads. Plan review and API review are conventions in `AGENTS.md`.

Two quality signals run outside the merge path:

- Stryker mutation testing runs weekly in `mutation.yml` and goes red below the `thresholds.break` floor. Per pull request, only a canary checks that an assertion still kills a mutant of its target file. A Timeout does not count there, while the weekly score counts Killed and Timeout.
- The paid eval lives in `ai-eval.yml`, not `ci.yml`. See [06](./06-ai-development.md#evaluation-tools). The weekly `ask-eval.yml` workflow runs the eval on `main`.

## Performance and visual coverage differs by surface

The per-route JS checker evaluates every route in the build's route manifest.
Both Lighthouse configurations collect the home page, `/pt`, `/cv`, `/summary`, `/links`, `/links/en` and every design-system page.
Both disable the INP assertion; the only INP guard is the shell keystroke check in `tests/e2e/cross-cutting.spec.ts`.

The home and design-system performance gates therefore do not establish latency or visual performance on every route.
Use the functional tests and route-specific measurements for those claims.
Screenshot baselines exist for the home sections and for `/cv`, `/summary`, `/links/en` and the `/pt` hero in `tests/visual/visual.spec.ts` (darwin and linux).
The design-system component screenshots in `tests/e2e/design-system-components.spec.ts` are darwin-only and CI ignores them, so no CI job compares them.

For component boundaries, read [04-components-and-state.md](./04-components-and-state.md). For active checks and commands, read [07-workflows.md](./07-workflows.md).
