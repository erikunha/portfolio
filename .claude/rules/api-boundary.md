---

paths:
- "app/api/**"
- "lib/rate-limit/rate-limit.ts"
- "lib/redis/redis.ts"
- "lib/redis/redis-env.ts"
- "features/ask/server/budget.ts"
- "features/ask/server/dedup.ts"
- "lib/server/**"
- "next.config.ts"

---

# API & server boundary rules

Path-scoped: loads only when working on API/server files. `STANDARDS.md` Ch.2 (API and server boundary) and Ch.9 (Security and privacy) hold the rules. The merge-blocking checks on this surface are the behavioral test suite (the required `test` job) and Semgrep. This file is guidance, not enforcement.

## Handler contract

- Route handlers go through `defineHandler`, which enforces the response
  envelope and the fixed order: **cross-site check → rate limit → content type →
  bounded body read → parse → validate → handle** (`maxBodyBytes` is required; a handler with `acceptsBeacons` skips the content type check). Do not reorder; the order is
  a security property (reject before reading or parsing untrusted input). A
  route outside `defineHandler` reads through `readBoundedBody` after its own
  limiter, and defers settlement or logging to `afterResponse`, never to work
  that runs after the stream closes. Held by behavioral tests + e2e, not source-grep.
- Read env only through the Zod accessors `lib/env.ts` and `lib/env-build.ts`
  (deploy metadata such as the commit SHA). Never read `process.env.*` directly
  in a handler: Biome's `noProcessEnv` fails `app/api/**` and every non-test file under
  `lib/` except the two env modules; a read that must stay carries a `biome-ignore` reason.
- Rate limiting is Upstash sliding-window, with fixed windows for the daily caps, via `lib/rate-limit/rate-limit.ts` (the table of
  limiters and their getters; it imports nothing from `features/ask`) and is
  **fail-open** (Redis down must not 500 the user); `ask` and `contact` fall back to an
  in-memory limit (`docs/adr/0025-rate-limit-fallback.md`). Keep that property. The
  `/api/ask` budget reservation is the exception: it fails closed with 503.
- `lib/redis/redis.ts` holds the one Redis client and its credential check;
  `features/ask/server/budget.ts` holds the monthly and daily spend budget and the
  reservation record (`settleReservation` or `abandonReservation` ends it);
  `features/ask/server/dedup.ts` holds the identical-question lock.
- Cron routes authorise through `requireCron(req)` in `lib/server/cron-auth.ts`
  and return its 401 response when it is non-null.
- Mail goes through `sendMail` in `lib/mail/mail.ts` (cached Resend client, timeout,
  optional `replyTo` and `idempotencyKey`); a route never builds a Resend client.
- A route keeps only HTTP concerns. Contact persistence and flow live in
  `features/contact/` (`submitContact`, `retryPendingContacts`) with injected deps.
- The MCP `ask_erik` tool answers in process through `askOnce`
  (`features/ask/server/ask-once.ts`) on `startAsk` (`features/ask/server/stream.ts`); it never imports
  `app/api/ask/route`. Every preflight gate applies to it.

## Security surface

- The behavioral tests and Semgrep block a merge on this surface: CI fails on a finding that
  `tests/fixtures/semgrep/baseline.json` does not hold. The `CodeQL` check is required on `main`. Editing `app/api/**`, `lib/rate-limit/rate-limit.ts`, `lib/redis/redis.ts`, `features/ask/server/budget.ts`, `features/ask/server/dedup.ts` or `next.config.ts` means
  re-reading the diff for the abuse paths each of them closes.
- Every security header, the CSP and `Reporting-Endpoints` included, comes from the
  static `headers()` in **`next.config.ts`**; there is no `proxy.ts`, so a header never
  depends on a per-request function. `__tests__/api/proxy-csp.test.ts` holds the CSP posture,
  `tests/e2e/contracts/csp-report-delivery.spec.ts` the delivery of a violation report;
  `Content-Security-Policy-Report-Only` is a probe beside the enforced CSP
  (`__tests__/api/csp-report-only.test.ts`), so a change to one policy keeps the other in step; the deploy
  smoke test checks that the headers arrive on the live host.

## The `/api/ask` AI feature

- Single model source of truth: `features/ask/server/model.ts` (`ASK_MODEL` =
  `anthropic/claude-haiku-5.5`); the eval harness imports the same const so it
  grades the shipped model. Do not hardcode a model string in the route.
- Ephemeral prompt cache via `providerOptions.anthropic.cacheControl` on the
  system `instructions`; output capped (`ASK_MAX_OUTPUT_TOKENS`), request-timeout guarded;
  the budget counts spend in nano-USD (`askBudgetCost` in `features/ask/server/usage.ts`, rates in
  `features/ask/wire/pricing.ts`), so cache reads are not charged at the uncached rate;
  no sampling parameters (Haiku 5.5 rejects them) and thinking disabled.
- Changes to the ask corpus, calibration, system prompt or the facts it renders
  (`content/ask-facts.ts`) require `pnpm ask:eval`.
- Eval publishing reads only the `EVAL_PUBLISH_REDIS_REST_*` secrets (an ACL user limited to
  `SET` on the `ask:eval:latest` key) and only on `main`; no workflow reads the production Upstash token.
