# Onboarding Guide

> A path through the application, its source and its checks, then the conventions and surprising behaviors.

Work flows from spec to plan check, plan, test-first implementation, the gate chain and squash-merge. A decision is recorded in the commit that makes it.
Git hooks and CI enforce checks.
Which AI tools you use, if any, and how you review before a PR are your own choice.

## Day 0: orient (about 1 hour)

1. Read [README.md](./README.md) (this knowledge base's index) and [02-domain.md](./02-domain.md). The product is a terminal-themed portfolio with reference documentation and one AI feature.
2. Read [development, review and release](./handbook/review-merge-release.md) for the path from idea to production, and [06](./06-ai-development.md) for how AI takes part and for the CI review files and git hooks.
   Skim the root `ARCHITECTURE.md` for the application structure and server boundaries.
3. Skim the root `STANDARDS.md` table of contents. Every chapter names its enforcement mechanism, and the gates report the rules.

## Day 1: run it and read the spine

1. `pnpm install && pnpm dev`.
   Open `/` and `/pt`.
   Toggle the `MOTION` switch (the top bar at 1280px and up, where it prints `MOTION: ON` or `MOTION: OFF`, or the `MOTION: ON` or `MOTION: OFF` row in the section drawer at any width).
   Open the menu and move between sections.
   Open `/design-system`.
   Hit `/api/healthz` and `/api/erik.json`.
   Public pages render without service keys.
   The ask, contact and cron routes need the keys listed in [05](./05-api-and-integrations.md).
2. Read these five files in order:
   - `app/_composition/SiteHome.tsx`: the terminal home composition (rendered by `app/(en)/page.tsx` and `app/(pt)/pt/page.tsx`); then inspect `/summary`, `/cv` (each with a `/pt` twin), `/links` (Portuguese) and `/links/en`.
   - `components/Module/Module.tsx`: the section wrapper.
   - `content/schemas.ts` and one content module such as `content/projects.ts`: how data is typed and validated.
   - `lib/server/route.ts`: the `defineHandler` API contract.
   - `features/ask/server/system-prompt.ts`: how the AI persona is built from live content.
3. Read [01-architecture.md](./01-architecture.md). It covers how a request becomes a page and how an action becomes a persisted effect.

## Day 2: the conventions that trip people

Read [Hidden knowledge](#hidden-knowledge) below. Four conventions matter most day to day:

- Keep shared section data in `content/*.ts`, in both languages. Check validation and client imports when you edit it.
- Client naming uses `*.client.*`, a `/client/` directory, or an App Router error filename.
- No raw hex outside `theme.css`. Use `var(--color-*)`.
- Animation islands mutate the DOM. The streamed shell answer is kept outside React state and painted at most once per `requestAnimationFrame`.

Then run `pnpm verify` once and read what each gate checks ([07](./07-workflows.md)).

Your first push runs `.husky/pre-push`: it blocks a direct push to `main`, requires a `<type>/<description>` branch name, and runs `pnpm verify:push` (the static gates and the unit tests the push can affect), which warns about uncommitted files.
There is no project review-stamp check.

## Day 3: make a first change

Two good first PRs:

1. **Edit a section's copy.** Change a line in a `content/*.ts` module, in the `en` and the `pt` entry.
   `pnpm validate-content` checks the schema.
   Add a `*.test.tsx` assertion if the shape changed.
   If the copy appears in the ask prompt or its eval corpus, run `pnpm ask:eval` ([06](./06-ai-development.md)).
2. **Add a design-system component variant.** Follow `Foo/Foo.tsx` plus `Foo/index.ts`, co-locate a test, document it (`check:component-docs`) and check it in `pnpm dev`.

Commit with a conventional scope (`feat(content): ...`). What to run and show before the change is finished: [Done means verified](../AGENTS.md#done-means-verified). Take the change all the way:

```mermaid
flowchart LR
    tdd["write a failing behavior test"] --> edit["implement"] --> commit["commit with a scope and any decision record"]
    commit --> push["push (passes pre-push)"]
    push --> pr["finish list; open PR"]
    pr --> conv["review the pull request"] --> ready["findings answered + Argos approved"] --> merge["squash-merge by the owner"]
    merge --> deploy["deploy"]
```

Runtime checks depend on the affected surface.

For a change to a path that `.claude/rules/api-boundary.md` lists, follow that rule.

## Five working rules

1. Scope every commit: `type(scope): subject`, with the feature area as the scope. commitlint rejects a commit without one.
2. Branch as `<type>/<description>`. The pre-push hook enforces it. Never commit on `main`.
3. Meet [Done means verified](../AGENTS.md#done-means-verified) before you call a change finished. The claude-review workflow reviews the PR only when an owner, member or collaborator comments `/claude-review`.
4. Fix a red gate by fixing the property. Do not disable the gate.
5. Record decisions in `docs/decisions/` with a reversibility note, and standing ones as ADRs in `docs/adr/`.

## Where answers live

| Question                         | Source                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| Why is this like this?           | `DECISIONS.md` (locked and rejected, ADRs, the latest month; older titles in `docs/decisions/closed-months.md`) |
| What is the rule here?           | `STANDARDS.md` chapter + the enforcing gate                                               |
| How do I do X workflow?          | [the runbooks](./handbook/review-merge-release.md#runbooks)                                            |
| What does this gate want?        | run it and read its output                                                                |
| What is the agent allowed to do? | `AGENTS.md` + `.claude/rules/*` + [06](./06-ai-development.md#agent-files) |
| What was just being worked on?   | recent commits and open PRs (no project handoff ledger)                                   |

## When you are stuck on a gate

| Symptom              | Remedy                                                  |
| -------------------- | ------------------------------------------------------- |
| Push blocked on main | push a feature branch and open a PR                     |
| Invalid branch name  | use a permitted `<type>/<description>` prefix           |
| commit rejected      | check the scope is present and the type is conventional |
| `AI Eval` waits      | add the `ai-eval` label to pay for the eval (remove it first if it is already on) |
| `AI Eval` fails      | read its text: the eval did not pass, or a step broke. The log has the detail      |

## Working independently

You can work independently when you can take a requirement through a spec and the plan check, implement it test-first, pass the gate chain, open a PR, take it to merge readiness and record the ADR. The [runbooks](./handbook/review-merge-release.md#runbooks) are the reference.

## Week 1: go deep where you work

| If you'll work on...  | Read                                                                                 | Then read the code                                          |
| --------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Sections / UI         | [04-components-and-state.md](./04-components-and-state.md)                           | `features/home/**`, `design-system/**`                |
| The AI feature        | [05-api-and-integrations.md](./05-api-and-integrations.md) §AI subsystem, [06-ai-development.md](./06-ai-development.md) §Evaluation tools | `app/api/ask/route.ts`, `features/ask/**`, `evals/ask/**` |
| Performance           | [08-performance-and-accessibility.md](./08-performance-and-accessibility.md)         | `app/_composition/SiteHome.tsx` (PPR), `Module.tsx`, the islands  |
| Reading views and links | [04-components-and-state.md](./04-components-and-state.md) §Page frames             | `features/reading/ui/**`, `features/links/ui/**`, `features/links/server/feed.ts` |
| The dev platform / CI | [06-ai-development.md](./06-ai-development.md), [07-workflows.md](./07-workflows.md) | `.claude/**`, `.agents/**`, `scripts/gates/check-*`, `.github/workflows/ci.yml`, `playwright.config.ts` |
| Anything risky        | [10-findings-and-debt.md](./10-findings-and-debt.md)                                 | the relevant `DECISIONS.md` entry                           |

## Who owns what (logical ownership)

One author owns the repository, so ownership here means subsystem boundary:

| Subsystem        | Boundary                                             | Entry point                        |
| ---------------- | ---------------------------------------------------- | ---------------------------------- |
| Page composition | `app/_composition/SiteHome.tsx` + `features/home/**` | the section list in `SiteHome.tsx` |
| Content/domain   | `content/**`                                         | `content/schemas.ts`               |
| Design system    | `design-system/**`                                   | `design-system/index.ts`           |
| BFF / API        | `app/api/**` + `lib/**`                              | `lib/server/route.ts`              |
| AI feature       | `app/api/ask` + `features/ask/**` + `evals/ask/**` | `features/ask/server/model.ts`                 |
| Reading views and links | `features/reading/ui/**` + `features/links/**` | `features/reading/ui/ReadingShell/ReadingShell.tsx` |
| Tests and gates  | `__tests__/**` + `tests/**` + `scripts/**`           | `playwright.config.ts`, `scripts/` |
| Dev platform     | `.claude/**` + `.agents/**` + `scripts/**` + `.github/**` | `AGENTS.md`                   |

## Hidden knowledge

### Conventions

- **Client naming accepts a suffix or directory.** `scripts/gates/check-client-naming.ts` accepts `*.client.tsx`/`*.client.ts`, `/client/` directories and App Router error filenames.
- **Section data belongs in `content/*.ts`, keyed by locale.** Validated content modules supply profile data and most section copy, as a `Record<SiteLocale, ...>` with an `en` and a `pt` entry; a change to one language lands in the other.
  Components also contain presentation labels, and `content/contact-copy.ts` keeps the contact form copy free of Zod, and `content/contact-rules.ts` holds the helpers the client imports so the copy table stays out of client chunks.
  Client-consumed modules stay Zod-free; `content/_validate-client-content.ts` validates their schemas during `pnpm validate-content`.
  It is the only parse site for `content/terminal-chrome.ts`, whose `shellChrome` and `contactChrome` reach the shell and the contact form.
  The same file parses `brand.ts`, the home link name that the brand icon in every header carries.
- **No raw hex outside `app/css/theme.css`.** Use `var(--color-*)`.
  Enforced by `lint:css-tokens`, which also rejects literal z-index values and hand-written focus rings (`--z-*`, `--focus-ring`).
  Complex CSS patterns become named classes under `@layer components`, in the stylesheet beside their owner or in a shared `app/css/components-*.css` partial; everything else is a Tailwind utility.
- **Per-keystroke, per-pixel and per-frame updates must not re-render React.** Mutate `textContent`, `style` or `setAttribute` directly, or coalesce with `requestAnimationFrame`.
- **`AGENTS.md` stays under its line budget and `CLAUDE.md` stays a thin import** (`check:harness-size`). New procedural rules go to a skill or a `.claude/rules/*` path-scoped file, not into `AGENTS.md`.
- **pnpm only.** Dependencies use caret or tilde ranges, never `latest`.
- **Commit scope is required** (`commitlint`), and `(design-system)`-scoped commits must regenerate the changelog (`pnpm changelog:sync`).

### Surprising behaviors

- **Every security header is static.** The CSP and `Reporting-Endpoints` come from `headers()` in `next.config.ts`, beside COOP, HSTS and the rest. There is no `proxy.ts`, so no per-request function sits in front of every route.
- **A report-only CSP probes the next tightenings.** `Content-Security-Policy-Report-Only` is `connect-src 'self'`, `script-src-attr 'none'`, `style-src-elem 'self'` and `style-src-attr 'unsafe-inline'` plus the reporting directives, so it tests whether the Vercel analytics host can leave `connect-src` and whether inline event handlers and injected `<style>` elements can be refused.
  It carries no `require-trusted-types-for`: the framework's chunk loader assigns a string to `script.src`, which logs a console error in WebKit and an inspector issue in Chromium.
  Reading the sink: `disposition: report` is a violation of one of the probe directives; `disposition: enforce` covers every directive of the enforced policy; a script or image violation appears once, and a connection or stylesheet from another origin appears under both.
- **`font-src` carries the `data:` scheme.** The platform inlines a font as a data: URI when it cannot load it from its own CDN, and a refused data: font costs Best Practices points.
  A font cannot execute script, and `script-src` still refuses a data: script, and `tests/e2e/contracts/csp.spec.ts` holds both halves of that at once.
- **`/api/ask` streaming is plain `text/plain` over a raw `ReadableStream`** - not SSE, and the AI SDK is server-side only.
  The wire protocol uses a NUL-prefixed `\x00ERR:` sentinel (`lib/http/stream-protocol.ts`) to carry mid-stream errors inside the text channel.
  The AI SDK does not throw on a provider failure: `onError` fires and `textStream` ends empty, so the route turns that into the sentinel itself.
  A stream the provider reports as `finishReason: 'interrupted'` (it ended without a completion signal) is treated the same way: the partial answer is kept, the sentinel follows, and the run is logged `errored`.
  A run cut off by the 30-second request deadline ends the same way.
- **The AI persona imports shared content.** `features/ask/server/system-prompt.ts` composes the system prompt from the _live_ `content/*` modules, and `PROMPT_VERSION` is a content hash of the prompt bytes. Change the content, the persona changes, and the prompt fingerprint changes.
- **The ask-eval corpus pulls ground truth from live content**, and includes expectations tied to those values. Run the eval after changing grounded claims; shared imports do not guarantee every narrative statement agrees.
- **The guitar EQ strip reads its values from `EqSpectrumSchema`, not from the markup.** The curve, the bars, the axis positions and the accessible name all follow from the bands in `content/guitar-rig.ts`. The DAW mixer schema requires the master channel last.
- **Failure behavior depends on the operation.** Rate limits and dedup fail open; logging failures are quiet.
  The contact and ask limits are the exception: a shared limiter that throws, or resolves with `reason: "timeout"` (`@upstash/ratelimit` reports that as success), hands the decision to a per-instance in-memory limit and logs at error. Instances count alone, so it is not a global quota. Missing Redis credentials still fail open ([ADR 0025](./adr/0025-rate-limit-fallback.md)).
  A fail-open Redis path logs at error only when Redis is configured: "not configured" (`isRedisNotConfigured`) is one warn per process, and a real Redis error stays at error level.
  Ask budget reservation (monthly and daily) fails closed with 503. Contact audit and outbox persistence fail closed with 502.
- **The spend budget fails closed.** A Redis error during reservation rejects the request. If `/api/ask` cannot resolve token usage, it keeps the reservation, with two exceptions: an upstream failure before any output releases it, and a run that ends before the first token is billed the reserved input tokens only.
- **`ASK_ENABLED` turns on only for `true`.** `/api/ask` serves for `true` (trimmed, any case) or an unset or blank value and answers 503 for every other value, with one warning for an unknown one; [10](./10-findings-and-debt.md#the-kill-switch-accepts-one-on-value) lists the values.
- **`next-env.d.ts` flips on a local prod build** (dev path ↔ prod path). Inspect that diff before deciding whether it belongs in the change.
- **The MCP `ask_erik` tool limits and de-duplicates per caller.** It runs the `/api/ask` pipeline in-process (`askOnce` in `features/ask/server/ask-once.ts`) with a synthetic `Request` and copies `x-vercel-forwarded-for`, `x-forwarded-for` and `x-real-ip` from the MCP request (`ctx.http.req`), so `getClientIp` (`lib/server/client-ip.ts`) sees the caller.
  A request the transport delivers without those headers (an in-memory transport) falls back to `'unknown'` and shares one hashed rate-limit bucket by design.
  Failures set `isError`; the result carries the request id in `_meta.requestId` and in a second text block, for `/api/log/forget`.
- **There is no `layout.tsx` directly under `app/`.** The site has two root layouts, `app/(en)/layout.tsx` and `app/(pt)/layout.tsx`, each setting `<html lang>` and rendering `RootShell`.
  Routes under `(pt)` are `/pt/**` and `/links`; routes under `(en)` are `/`, `/cv`, `/summary`, `/privacy`, `/links/en` and `/design-system/**`.
  So `/links` is the Portuguese page and `/links/en` the English one.
- **Static routes declare `ensureStatic = 'navigation'`.** The export makes Next fail the build if the route reads `connection()`, `cookies()`, `headers()` or uncached data. `__tests__/meta/ensure-static-routes.test.ts` holds the list of routes.
- **No section reads the user agent.** Layout differences are CSS. The DAW mixer ships both variants ([10](./10-findings-and-debt.md#the-mixer-ships-both-variants-to-every-visitor)). The Measured reads are `use cache` components ([10](./10-findings-and-debt.md#the-measured-blocks-can-be-a-day-old)).
- **Motion starts on.** A first visit has `body[data-motion="full"]` even when the operating system asks for reduced motion; only a stored `erik.motion = off` starts it off.
- **The ask log stores redacted text.** `features/ask/server/interaction-log.ts` runs `withoutCredentials` (passwords, tokens and keys) and then `redactPii` (emails, phone numbers and CPF numbers) over the question and answer, keeps the 500 characters of the question the model saw and up to 4,000 of the answer, and keeps the row 90 days; `/api/log/forget` deletes it, and every row of its conversation, by any one request id.
- **`/api/log/forget` never returns a deleted count** and answers a known and an unknown id with the same body, so the endpoint cannot confirm an id. `/api/log` stores no IP.

### Naming map (decode the filesystem)

| Pattern                        | Meaning                                                              |
| ------------------------------ | -------------------------------------------------------------------- |
| `Foo/Foo.tsx` + `Foo/index.ts` | one component per folder, barrel-exported                            |
| `*.client.tsx`                 | client island/chrome (ships JS)                                      |
| `*Lazy.{tsx,client.tsx}`       | dynamic-import wrapper                                               |
| `DawMixerDesktop.tsx` and `*Mobile` parts | the two mixer layouts, both rendered and one shown by CSS |
| `_components/` `_lib/`         | route-private (underscore = not public API)                          |
| `sec-*` (id)                   | section or nested anchor; `content/section-registry.ts` lists only sections |
| `*.e2e.ts` / `*.test.tsx`      | Playwright / Vitest, co-located                                      |
| `lib/**/*.client.ts(x)`        | client-side lib code (`lib/hooks`, `lib/dom`, `lib/errors`, `lib/state`) |

### Things that look wrong but are intentional

- `/api/erik.json` does not use the `defineHandler` envelope. It is a machine-readable document, so it returns raw JSON with long cache headers.
- `lib/class-names/cn.ts` uses `clsx`, not `tailwind-merge`, for the bundle budget. No two utilities in one component may set the same property, and `design-system/design-system-class-conflicts.test.tsx` holds that.
- The `scripts/gates/contrast-check.ts` gate imports `parseThemeColors` from the DS docs `theme-tokens.ts`, so both read the same colour declarations. A parser change reaches the gate.

### Where is X

| Looking for...             | It's in...                                                |
| -------------------------- | --------------------------------------------------------- |
| the page composition       | `app/_composition/SiteHome.tsx`                                 |
| a section's copy           | `content/<section>.ts`                                    |
| the API contract           | `lib/server/route.ts` (`defineHandler`)                   |
| rate limits                | `lib/rate-limit/rate-limit.ts` (the Redis client is `lib/redis/redis.ts`)  |
| spend budget, dedup lock   | `features/ask/server/budget.ts`, `features/ask/server/dedup.ts`                   |
| the AI system prompt       | `features/ask/server/system-prompt.ts` (facts in `content/ask-facts.ts`) |
| the ask request pipeline   | `features/ask/server/preflight.ts`, then `stream.ts` over `stream-answer.ts` (SDK), `stream-encoding.ts` (wire bytes) and `stream-settlement.ts` (budget, storage, metrics) |
| the AI evals               | `evals/ask/` |
| MCP tools                  | `lib/agent/mcp-tools.ts` (route in `app/api/mcp/route.ts`) |
| the section order          | `app/_composition/SiteHome.tsx`; ids and navigation order in `content/section-registry.ts` |
| locale helpers and paths   | `content/site-locale.ts`                                  |
| the YouTube feed           | `features/links/server/feed.ts`                           |
| which CI jobs a change runs | `scripts/ci/detect-changes-paths.ts`                        |
| CSP / security headers     | `next.config.ts` `headers()`                              |
| shared design tokens       | `app/css/theme.css` (`@theme`)                            |
| motion state               | `lib/motion/motion.ts` + `body[data-motion]` (not React)         |
| cross-island events        | `lib/dom/events.ts` (window CustomEvents)                     |
| why a decision was made    | `DECISIONS.md` index, then `docs/decisions/` or `docs/adr/` |
| an enforcement rule        | `STANDARDS.md` (chapter) + `.husky/*` + `scripts/gates/check-*` |
