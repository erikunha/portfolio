# Architecture Findings & Technical Debt

> Constraints and maintenance risks visible in the implementation.

## The ask route has a separate request pipeline

`/api/ask` runs its own pipeline (`lib/ask/preflight.ts`, then `lib/ask/stream.ts`) so it can return a plain-text stream. It reuses the cross-site check, the bounded body reader and the hashed client key, but it calls the rate limiter, parses and validates by itself, and answers pre-stream failures as `{ error: string }` instead of the `{ ok, requestId, error }` envelope. `defineHandler` centralizes the same stages for contact and log operations. Several other routes also use bespoke handlers, including cron, health, profile and MCP endpoints.

Changes to request validation or rate-limit behavior need comparison across the applicable handlers. A change to `defineHandler` does not reach the ask route.

## The kill switch is an off-list

`/api/ask` answers 503 only when `ASK_ENABLED`, trimmed and lower-cased, is `false`, `0`, `off`, `no` or `disabled`. Unset or any other value leaves the route on, so a misspelled value does not stop spending. `__tests__/ask/ask-killswitch-behavioral.test.ts` holds the accepted keywords and that an unset value leaves the route on; nothing in the code or the tests rejects or warns on an unknown value.

## Clients without an address share one rate-limit bucket

`getClientIp` (`lib/server/client-ip.ts`) reads `x-vercel-forwarded-for`, then `x-real-ip`, then the first `x-forwarded-for` entry, skips a value that is not an IP address, and falls back to `unknown`. Every request with no valid header shares that one bucket. On Vercel the platform headers are always set. The cases that reach the fallback are local development and an MCP request delivered by an in-memory transport, where `ask_erik` then shares the `rl:ask` allowance of eight requests per hour and the same spend budget.

## The Content Security Policy allows inline scripts and styles

The `headers()` in `next.config.ts` set `script-src 'self' 'unsafe-inline'` and `style-src 'self' 'unsafe-inline'`. A nonce would break the inline flight scripts of the statically generated pages, so the policy cannot block an injected inline script. Output escaping carries that weight: pages render text through React, the only `dangerouslySetInnerHTML` is the build-time motion bootstrap in `RootShell`, and JSON-LD values go through `serializeJsonLd`. The policy still blocks framing, plugins, foreign form targets and any script, font or connect source other than the site and the two Vercel analytics hosts.

## PSI health depends on a daily refresh

`vercel.json` schedules `/api/psi-refresh` once daily. `/api/status` uses the `meta:psi-last-run` timestamp and reports `stale: true` when it is absent or older than 25 hours. The refresh handler writes that timestamp when at least one strategy succeeds. A partial score failure still returns 500; failure of both strategies leaves the timestamp unchanged.

A fresh health response describes the refresh timestamp. It does not prove both PSI strategies returned usable scores. Inspect the cached score records when diagnosing a missing metric.

## The mixer ships both variants to every visitor

The home is static, so the mixer cannot be picked per request: both variants are in the HTML and CSS shows the phone mix under `(pointer: coarse)` below 48rem. The hidden variant still costs HTML bytes, and the desktop islands hydrate on a phone that never shows them. A touch tablet or a phone in landscape at 768px or wider gets the desktop table. `tests/e2e/mixer-mobile.spec.ts` holds the selection per viewport and `tests/e2e/module-estimate-drift.spec.ts` holds the `#sec-guitar` estimate for both pointers at every width.

## The Measured blocks can be a day old

`AiMetricsData` and `PerfData` are read while the page renders and kept for a day after a good read. A new ask eval appears when the `revalidate-home` job of `ask-eval.yml` calls `POST /api/measured-revalidate` after it publishes on `main`, or at the next revalidation if that call fails (`scripts/eval/ask-eval.ts` itself writes Redis and calls nothing); the PSI cron marks its tag stale, served at once while it refreshes. The ask stale label and the Lighthouse stale age are computed when the page renders, so they can lag by up to a day. The ask error box has no retry link; a failed read is retried by the minutes cache life.

## Review and quality checks differ in how they run

Git hooks and CI run deterministic checks on every change. `claude-review.yml` runs only when an owner, member or collaborator comments `/claude-review`, and it is never a merge requirement. The review that runs before the merge follows `REVIEW.md`, and it is not a gate on the conversation: nothing in CI reads the review threads. Plan review and API review are conventions in `AGENTS.md`.

Two quality signals run outside the merge path. Stryker mutation testing runs weekly in `mutation.yml`, outside the merge path, and the job is red below the `thresholds.break` floor; per pull request only a canary checks that an assertion still Kills a mutant of its target file (a Timeout does not count there, while the weekly score counts Killed and Timeout). The paid eval is opt-in and lives in `ai-eval.yml`, not `ci.yml`: its `AI Eval` check pays only for an open, labelled, same-repository pull request whose diff touches the LLM path, once per LLM content, passes with a logged reason for every other case, and never pays for an event Dependabot triggered. The weekly `ask-eval.yml` workflow runs the eval on `main`.

## Performance and visual coverage differs by surface

The per-route JS checker evaluates every route in the build's route manifest. Both Lighthouse configurations collect the home page, `/pt`, `/cv`, `/summary`, `/links`, `/links/en` and every design-system page. Both disable the INP assertion; the only INP guard is the shell keystroke check in `tests/e2e/cross-cutting.spec.ts`.

The home and design-system performance gates therefore do not establish latency or visual performance on every route. Use the relevant functional tests and route-specific measurements before making those claims. Screenshot baselines exist for the home sections and for `/cv`, `/summary`, `/links/en` and the `/pt` hero in `tests/visual/visual.spec.ts` (darwin and linux). The design-system component screenshots in `tests/e2e/design-system-components.spec.ts` are darwin-only and CI ignores them, so no CI job compares them.

## Reference docs have few gates

`check:doc-drift` checks the marked directory tree in `ARCHITECTURE.md` and that every `pnpm` script a doc names exists. Six checks compare claims in these documents with the code: the component counts in `04-components-and-state.md` (`__tests__/design-system-doc-counts.test.ts`), the scroll-region list in `08-performance-and-accessibility.md` (`__tests__/scroll-regions.test.tsx`), the section and deferred-module counts in `docs/README.md` and `ARCHITECTURE.md` (`__tests__/docs-section-counts.test.ts`), the design tokens the docs name (`__tests__/meta/docs-name-real-tokens.test.ts`), the numbers the README states and the project card counts (`__tests__/meta/docs-numbers.test.ts`) and the ask model id every doc names (`__tests__/meta/docs-model-id.test.ts`). Every other claim in these documents is checked by review.

## Maintenance map

```mermaid
flowchart TD
    subgraph shared["Shared service constraints"]
        ask["Ask route: separate gate sequence, off-list kill switch"]
        bucket["Unknown-address clients share one limiter bucket"]
        csp["CSP: inline scripts and styles allowed"]
        psi["PSI health: refresh timestamp, not per-strategy success"]
        mixer["Mixer: both variants in the HTML, CSS shows one"]
        measured["Measured blocks: cached up to a day"]
    end
    subgraph coverage["Verification scope"]
        review["Review: opt-in comment, not a merge gate"]
        perf["Lighthouse: home, reading and links routes, all DS pages; INP assertion off"]
        js["Route JS: every manifest route, 165.4KB total"]
        visual["Screenshots: home sections and four route pages; DS components darwin-only"]
        docs["Docs: few gated claims"]
    end
    ask --> bucket
    psi --> measured
```

For component boundaries, read [04-components-and-state.md](./04-components-and-state.md). For active checks and commands, read [07-workflows.md](./07-workflows.md).
