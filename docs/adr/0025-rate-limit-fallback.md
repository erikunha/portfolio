# 0025. Contact and ask keep a limit when the shared limiter is down

Date: 2026-12-21
Status: Accepted
Log: [Rate limit fallback](../decisions/2026-12.md#2026-12-21-eb5e)

## Context

Every rate limit failed open. A Redis outage removed the limit on the two routes where an unlimited caller costs the most: contact sends mail and ask starts a model call. `@upstash/ratelimit` does not throw when its 5 second timeout passes: it resolves with `success: true` and `reason: "timeout"` ([Upstash timeout docs](https://upstash.com/docs/redis/sdks/ratelimit-ts/features#timeout), read 2026-12-21; confirmed in the installed 2.2.4).

## Decision

This narrows the STANDARDS.md line "Fail-open versus fail-closed is a choice per control: rate limiting and identical-question dedup fail open". When the shared contact or ask limiter throws or times out, `lib/rate-limit/rate-limit.ts` asks a module-level in-memory sliding window with the same limit and window, holding 5000 callers at most. Missing Redis credentials still fail open, so development, end-to-end tests and evals run without a limit. The ask daily limit is a fixed window from 00:00 UTC in the shared store and 24 rolling hours in memory. Each fallback logs one error line with the limiter and the cause, and no address or key. A refusal after the first one for a caller is marked `repeat` until the reset the first one reported, whether the shared or the memory limiter answered, so the ask route writes one refusal counter for it. That memory is per instance and holds 5000 callers at most. The other limiters and dedup are unchanged.

## Alternatives

Failing closed would take both routes down with Redis. A second shared store adds a service for a rare outage.

## Consequences

Each server instance counts alone and starts empty. This bounds abuse during an outage and is not a global quota. A caller evicted by the key bound starts again. A request that timed out can still be counted in the shared store later.

## Enforced by

`lib/rate-limit/rate-limit.fallback.test.ts` and `lib/server/fallback-limit.test.ts`.

## Revisit triggers

Revisit when either route needs a global quota during an outage, or when the limiter library changes what it returns on a timeout.
