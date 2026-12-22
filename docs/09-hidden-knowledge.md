# Hidden Knowledge

> Implicit conventions and surprising behaviors.

## Conventions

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

## Surprising behaviors

- **Every security header is static.** The CSP and `Reporting-Endpoints` come from `headers()` in `next.config.ts`, beside COOP, HSTS and the rest. There is no `proxy.ts`, so no per-request function sits in front of every route.
- **A report-only CSP probes the next tightenings.** `Content-Security-Policy-Report-Only` is `connect-src 'self'`, `script-src-attr 'none'`, `style-src-elem 'self'` and `style-src-attr 'unsafe-inline'` plus the reporting directives, so it tests whether the two Vercel hosts can leave `connect-src` and whether inline event handlers and injected `<style>` elements can be refused.
  It carries no `require-trusted-types-for`: the framework's chunk loader assigns a string to `script.src`, which logs a console error in WebKit and an inspector issue in Chromium.
  Reading the sink: `disposition: report` is a violation of one of the probe directives; `disposition: enforce` covers every directive of the enforced policy; a script, style or image violation never appears twice.
- **`font-src` carries the `data:` scheme, and only `font-src`.** The platform inlines a font as a data: URI when it cannot load it from its own CDN, and a refused data: font costs Best Practices points.
  A font cannot execute script, so the relaxation stops at fonts: `script-src` still refuses a data: script, and `tests/e2e/contracts/csp.spec.ts` holds both halves of that at once.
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
- **The spend budget fails closed.** A Redis error during reservation rejects the request. If `/api/ask` cannot resolve token usage, it keeps the reservation.
- **`ASK_ENABLED` and `LANGFUSE_ENABLED` both turn on only for `true`.** `/api/ask` serves for `true` (trimmed, any case) or an unset value and answers 503 for every other value, with one warning for an unknown one; [10](./10-findings-and-debt.md#the-kill-switch-accepts-one-on-value) lists the values. Telemetry stays inert unless `LANGFUSE_ENABLED` is exactly `'true'`.
- **`next-env.d.ts` flips on a local prod build** (dev path ↔ prod path). Inspect that diff before deciding whether it belongs in the change.
- **The MCP `ask_erik` tool limits and de-duplicates per caller.** It runs the `/api/ask` pipeline in-process (`askOnce` in `features/ask/server/ask-once.ts`) with a synthetic `Request` and copies `x-vercel-forwarded-for`, `x-forwarded-for` and `x-real-ip` from the MCP request (`ctx.http.req`), so `getClientIp` (`lib/server/client-ip.ts`) sees the caller.
  A request the transport delivers without those headers (an in-memory transport) falls back to `'unknown'` and shares one hashed rate-limit bucket by design.
  Failures set `isError`; the result carries the request id in `_meta.requestId` and in a second text block, for `/api/log/forget`.
- **There is no root `app/layout.tsx`.** The site has two root layouts, `app/(en)/layout.tsx` and `app/(pt)/layout.tsx`, each setting `<html lang>` and rendering `RootShell`.
  Routes under `(pt)` are `/pt/**` and `/links`; routes under `(en)` are `/`, `/cv`, `/summary`, `/links/en` and `/design-system/**`.
  So `/links` is the Portuguese page and `/links/en` the English one.
- **Static routes declare `ensureStatic = 'navigation'`.** The export makes Next fail the build if the route reads `connection()`, `cookies()`, `headers()` or uncached data. `__tests__/meta/ensure-static-routes.test.ts` holds the list of routes.
- **No section reads the user agent.** Layout differences are CSS. The DAW mixer ships both variants ([10](./10-findings-and-debt.md#the-mixer-ships-both-variants-to-every-visitor)). The Measured reads are `use cache` components ([10](./10-findings-and-debt.md#the-measured-blocks-can-be-a-day-old)).
- **Motion starts on.** A first visit has `body[data-motion="full"]` even when the operating system asks for reduced motion; only a stored `erik.motion = off` starts it off.
- **The ask log stores redacted text.** `features/ask/server/interaction-log.ts` runs `redactPii` (emails and phone numbers) over the question and answer, cuts them to 500 and 1000 characters, and keeps the row 90 days; `/api/log/forget` deletes it, and every row of its conversation, by any one request id.
- **`/api/log/forget` never returns a deleted count** and answers a known and an unknown id with the same body, so the endpoint cannot confirm an id. `/api/log` stores no IP.

## Naming map (decode the filesystem)

| Pattern                        | Meaning                                                              |
| ------------------------------ | -------------------------------------------------------------------- |
| `Foo/Foo.tsx` + `Foo/index.ts` | one component per folder, barrel-exported                            |
| `*.client.tsx`                 | client island/chrome (ships JS)                                      |
| `*Lazy.{tsx,client.tsx}`       | dynamic-import wrapper                                               |
| `*Desktop.tsx` / `*Mobile.tsx` | dual-variant inner RSC, both rendered and one shown by CSS           |
| `_components/` `_lib/`         | route-private (underscore = not public API)                          |
| `sec-*` (id)                   | section or nested anchor; nested anchors may be exempt from ordering |
| `*.e2e.ts` / `*.test.tsx`      | Playwright / Vitest, co-located                                      |
| `lib/**/*.client.ts(x)`        | client-side lib code (`lib/hooks`, `lib/dom`, `lib/errors`, `lib/state`) |

## Things that look wrong but are intentional

- `/api/erik.json` does not use the `defineHandler` envelope. It is a machine-readable document, so it returns raw JSON with long cache headers.
- `lib/class-names/cn.ts` uses `clsx`, not `tailwind-merge`, for the bundle budget. No two utilities in one component may set the same property, and `design-system/design-system-class-conflicts.test.tsx` holds that.
- The DS docs `theme-tokens.ts` and the `scripts/gates/contrast-check.ts` gate parse `theme.css` with the same regex, so they read the same declarations. Compare both when you change the parser.

## Where is X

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
| the section order and ids  | `content/section-registry.ts`                             |
| locale helpers and paths   | `content/site-locale.ts`                                  |
| the YouTube feed           | `features/links/server/feed.ts`                           |
| which CI jobs a change runs | `scripts/ci/detect-changes-paths.ts`                        |
| CSP / security headers     | `next.config.ts` `headers()`                              |
| design tokens              | `app/css/theme.css` (`@theme`)                            |
| motion state               | `lib/motion/motion.ts` + `body[data-motion]` (not React)         |
| cross-island events        | `lib/dom/events.ts` (window CustomEvents)                     |
| why a decision was made    | `DECISIONS.md` index, then `docs/decisions/` or `docs/adr/` |
| an enforcement rule        | `STANDARDS.md` (chapter) + `.husky/*` + `scripts/gates/check-*` |
