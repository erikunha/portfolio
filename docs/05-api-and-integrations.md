# API & Integrations

> The BFF layer: the `defineHandler` contract, every API route, the external integrations and the security surface. Request sequence diagrams are in [01](./01-architecture.md#end-to-end-data-flow-2---apiask-the-streaming-ai-feature).

## The `defineHandler` envelope (`lib/server/route.ts`)

The shared API contract. Contact, error logging, field vitals and log erasure use it. Streaming, cron, cache revalidation, health, CSP report, document and MCP routes use bespoke handlers.

```ts
export function defineHandler<TSchema extends ZodTypeAny>(
  opts: DefineHandlerOpts<TSchema>,
): (req: NextRequest) => Promise<Response>;
// opts: { schema, rateLimit, maxBodyBytes, rateLimitErrorMessage?, acceptsBeacons?, handler }
// ctx passed to handler: { body, ipHash, receivedAtMs, requestId, req }
```

**Pipeline order.** The order is the security property.
1. `requestId = crypto.randomUUID()`.
   A request whose `Sec-Fetch-Site` is neither `same-origin` nor `none` is refused with `403 forbidden_origin` before anything else runs (`isCrossSiteRequest` in `lib/server/fetch-metadata.ts`).
   Contact, ask and `/api/log/forget` answer 415 to a body that is not `application/json`, after the rate limit and before reading it, because a cross-site `text/plain` post skips the browser preflight. `/api/log` and `/api/vitals` receive beacons, so they set `acceptsBeacons` and keep only the `Sec-Fetch-Site` check.
   When that header is absent, an `Origin` whose host is not the request `Host` is refused the same way (`isForeignRequest`). A request with neither header (curl, server calls) passes.
   Then `ipHash = clientRateLimitKey(req)`, the salted hash of the `getClientIp` bucket.
   Hashing never fails a request: without the shared salt in time it uses an instance salt (see the security surface).
2. Rate limit before the body parse: `rateLimit().limit(ipHash)`.
   On a throw from the limiter the handler logs and fails open. For contact, a shared limiter that throws or times out (1 second for each of its two counters) does not reach the handler: `lib/rate-limit/rate-limit.ts` applies the same limit in memory, per server instance, so it is not a global quota ([ADR 0025](./adr/0025-rate-limit-fallback.md)). Missing Redis credentials still fail open.
   On `!success` it answers `429` with `Retry-After` in whole seconds (rounded up, at least 1) from the limiter's `reset`, or no header when the limiter returns no usable reset.
   The shell turns the header into a countdown. Without it an answer that carries the route's own error shows no duration, and `forget` and the receipt's erase control wait 60 seconds.
3. Read the body up to `maxBodyBytes`, then parse it as JSON. A parse error answers `400 invalid_json`.
4. Validate with `schema.safeParse(raw)`. A failure answers `400 validation_failed` with `issues`, each only a field `path` and a `code`.
5. Call `handler(ctx)` with the `ipHash` from step 1 and `receivedAtMs`, the time the request arrived. The context carries no raw IP.

**Envelope.** Success is `{ ok: true, requestId, data? }`. Error is `{ ok: false, requestId, error: { code, message, issues? } }`. Every response carries `X-Request-Id`.

The [edge limit](#edge-limit) is the exception on every `/api/` path.
Its 429 comes before any route, has a plain text body and is not this envelope: a client finds no `requestId` and no `error` object.
So the clients decide on the status, not on the body.
`ContactForm` shows its rate limit message and keeps the typed text, because nothing was sent.
The shell and its `forget` command show the rate limit with the wait from `Retry-After`, or one minute when neither that header nor a JSON error came.

`readBoundedBody` waits at most 5 seconds for the whole body, on every route that uses it. Past that the answer is `400 invalid_body`.

`ApiErrorCode` is one of `rate_limited`, `invalid_json`, `invalid_body`, `payload_too_large`, `validation_failed`, `forbidden_origin`, `unauthorized` and `storage_unavailable`. `withBodyLimit` answers `payload_too_large` with HTTP 413. `/api/psi-refresh` also returns `refresh_failed` (HTTP 500) in the same envelope. An unknown city version returns `not_found` (HTTP 404).

The GET and cron routes (`/api/healthz`, `/api/status`, `/api/lighthouse`, `/api/psi-refresh`, `/api/contact-retry`, `/api/error-digest`) and `/api/measured-revalidate` return their 429 and 401 failures in this envelope.
`/api/lighthouse`, `/api/psi-refresh`, `/api/contact-retry`, `/api/error-digest` and `/api/measured-revalidate` use it for success too.
`/api/healthz`, `/api/status`, `/api/erik.json` and `/api/city/[version]` answer success with bare JSON, because readers outside these routes parse those bodies.
[`STANDARDS.md`](../STANDARDS.md) chapter 2 lists every exception.
`/api/ask` answers its pre-stream failures as `{ error: string }`, which `useAskStream` and the MCP `ask_erik` tool parse.
A body it cannot read, such as one over the cap, uses the shared envelope.

`/api/psi-refresh` also stores the lab metric breakdown per strategy in `lh:metrics:<strategy>` (FCP, LCP, TBT, CLS, Speed Index, the LCP element selector and `fetchedAt`, with `null` for a missing audit).
It has the same 25-hour lifetime as the scores.
The route returns it as `data.metrics: { desktop, mobile }` beside `data.desktop`, `data.mobile` and `data.durationMs`.
When a strategy fails it answers 500 with `refresh_failed` and one `error.issues` entry per failed strategy.
An answer with any of the four category scores missing or null counts as a failed read: nothing is stored, and pages keep the last good scores marked stale, or show them as unavailable when there are none.

`/api/contact` answers under a message id, not the request id: a UUID from an HMAC-SHA-256 of the cleaned name, email and message, with a key derived from `RESEND_API_KEY` (`features/contact/server/message-id.ts`). With no key it is a random UUID.
It is the response `requestId`, the `X-Request-Id` header, the record key, the Resend idempotency key and the `Ref:` line of the email.
The same message sent again is the same message: it has one stored record, and Resend sends it once within its 24 hour window.
Refusals made before that id exists (403, 415, 413, 400, 429) carry a random request id.

When the store fails or misses its 2 second deadline, `/api/contact` still sends the message and answers `200` if Resend accepts it.
Each server instance makes at most 20 such sends in 24 hours.
If the send fails, the queue steps run anyway and answer `202 queued` when the write had landed late, else `502 storage_unavailable`.
The queue steps after a failed send share a 3 second deadline; past it the answer is `502 delivery_unavailable`.
The request has one budget of 18 seconds from arrival: the send gets 10 seconds or what is left after reserving 3 for the queue, whichever is less, and is skipped when nothing is left.

Contact delivery also uses `202 { ok: false, requestId, error: { code: 'queued', message } }`.
The message is saved under `contact:msg:<messageId>` for retry, but Resend has not accepted delivery.
The `/api/contact-retry` cron sends it at least once, however late the run.
After a failed send it keeps trying while the latest `queued` answer is under 24 hours old, the Resend idempotency window, and `CONTACT_MAX_RETRY_ATTEMPTS` caps the failed sends.
[`ARCHITECTURE.md`](../ARCHITECTURE.md) describes the retry.

`ContactForm` shows the 202 as saved with the send not confirmed and offers LinkedIn for a faster reply.
It never shows a server `error.message`.
It maps `error.code` to locale copy (`contactErrorMessage` in `content/contact-rules.ts`).
A `200` carries the `requestId`, the same id stored as the message key and printed as `Ref:` in the email.

## API route table

| Route                | Method     | Built on                        | What it does                                                                        | Auth/secret                  | Failure mode                                                                                                                                                                                                             |
| -------------------- | ---------- | ------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/ask`           | POST       | bespoke (streaming)             | LLM "ask Erik", `text/plain` stream                                                 | AI Gateway key/OIDC; Upstash | 429 past 8 an hour or 20 per UTC day per client; the redacted exchange is kept 90 days in `ask:log:*`; dedup fail-open; rate limit falls back to a per-instance count on outage (429 carries `Retry-After`); mid-stream errors → `STREAM_ERR_SENTINEL`; 30s/12s/1s timeouts; budget fail-closed                                                                           |
| `/api/contact`       | POST       | `defineHandler`                 | contact form → KV (90-day audit) → Resend                                           | `RESEND_API_KEY`             | 429 past 3 per 10 minutes or 10 per day per client; body not in after 5s → 400 `invalid_body`; filled `hp_check` honeypot → 400 `rejected`; KV failure or 2s deadline → sent without a copy (200), or 502 `storage_unavailable` when that send fails or 20 were made in 24h by the instance; accepted → 200; provider error or 10s timeout → outbox and 202 `queued`; full outbox (200 pending) or an outbox write whose id is confirmed absent → stored message deleted and 502 `delivery_unavailable`; unreadable outbox or queue steps past 3s → message kept and 502 `delivery_unavailable` |
| `/api/contact-retry` | GET (cron) | bespoke                         | retries pending contact messages, oldest first                                      | **`CRON_SECRET`** Bearer     | 401 for missing/wrong secret; counts in `data`; twice daily, `0 4 * * *` and `0 16 * * *`; every queued message is sent at least once; after a failed send, up to 3 failures while under 24 hours old; each drop is logged with its reason; a give-up (past 24 hours or out of attempts) shows in `/api/status`; a finished run is recorded; if time permits, the run checks [city freshness](07-workflows.md#refresh-the-pull-request-snapshot-now)                                                                                    |
| `/api/healthz`       | GET        | bespoke                         | liveness probe: SHA; function up and Redis reachable | none                         | 200 ok, **503 degraded** when Redis does not answer a ping; 429 past 120 a minute per client (fail-open, `Retry-After: 60`; see [Edge limit](#edge-limit)); `no-store` |
| `/api/status`        | GET        | bespoke                         | freshness: SHA, PSI age, `stale` flag, scheduled jobs, contact give-ups | none                         | 200, or 429 past the 120 a minute limit it shares with `/api/healthz` (see [Edge limit](#edge-limit)); `stale` true when `meta:psi-last-run` is missing, invalid or older than 25h, when `lh:scores:desktop` or `lh:scores:mobile` is missing, malformed or older than 25h, or when Redis fails; `psiScores` has one boolean per strategy; `jobs` and `contactGiveUps` as described below the table; `no-store` |
| `/api/error-digest`  | GET (cron) | bespoke                         | daily digest of the previous UTC day's client and server error fingerprints (`errday:<day>` index, `err:*`, `errlast:*`, `errn:*`, `erruntag:*`) | **`CRON_SECRET`** Bearer     | 401 on bad secret; mails fingerprints that are new (no `errseen:<fp>`) or at 20+ reports; leaves out fingerprints tagged `origin` foreign or crawler in every release, and counts them in one line; server fingerprints (`srv-`) get their own block, and each block lists at most 25; adds one line for each daily cap that was reached, naming it: `errcap:<day>` for the global client report cap, `errcapsrv:<day>` for the server error cap; URLs and bare hosts in messages and releases become `<url>`; 503 when the index read fails; 502 when the mail fails (markers stay unset); a truncated index read mails what it found, flags it and sets no markers; a run that leaves nothing unsent is recorded; error records live 7 days and `errseen:*` markers 30; with something to mail and no `RESEND_API_KEY` it answers 200 with `mailed: false`, sets no markers and is not recorded, so `/api/status` shows the job late; `0 5 * * *` |
| `/api/psi-refresh`   | GET (cron) | bespoke                         | daily PSI refresh, writes freshness key                                             | **`CRON_SECRET`** Bearer     | 401 on bad secret; 500 `refresh_failed` when a strategy fails; partial-fail still writes key; only a run with both strategies fresh is recorded as a job success; forced refresh retries HTTP 429/5xx and an answer with missing scores (2 attempts, 500 to 1000ms backoff) within the remaining time budget (`0 3 * * *`)                                                         |
| `/api/measured-revalidate` | POST | bespoke | marks the Measured cache tags stale so the static home re-reads Redis: `target=ask` (`measured:ask-eval`), `psi` (`measured:psi-scores`) or `all`; reads and writes no Redis | **`CRON_SECRET`** Bearer | 401 on a missing or wrong secret; 400 for a missing, repeated or other `target`; `revalidateTag(tag, 'max')`, so no view waits; called by `ask-eval.yml` and `measured-refresh.yml`, no cron entry |
| `/api/csp-report`    | POST       | `withRateLimit`                 | CSP violation sink                                                                  | per-IP sliding window, 60 a minute (`rl:csp-report`) | reads at most 4096 bytes of `application/csp-report` or `application/reports+json`; logs one `csp violation` warning per report (directive, blocked host, document path, disposition), at most 10 per request; drops browser-extension sources; adds the logged violations to the daily counter `csp:report:<day>` (below); answers 204; 400 for another content type, 413 past the cap |
| `/api/city/[version]` | GET       | exempt                          | the pull request data file of one snapshot                                          | path                         | no route limit, only the [edge limit](#edge-limit); `public, max-age=31536000, immutable`; an unknown version is a 404 with `no-store`                                                                      |
| `/api/erik.json`     | GET        | exempt                          | machine-readable hiring profile                                                     | none                         | no route limit, only the [edge limit](#edge-limit); `Cache-Control: public, max-age=86400, stale-while-revalidate=3600`                                                                                                                                                                                    |
| `/api/lighthouse`    | GET        | bespoke                         | stored desktop PSI scores, in `data`                                                | `PSI_API_KEY` (server side)  | per-IP limit of 30 a minute (429, fail-open); a cache miss calls PSI, then serves the last good score (kept 7 days) or the all-zero `LIGHTHOUSE_FALLBACK`                                                                                                                                         |
| `/api/log`           | POST       | `defineHandler`                 | client error capture → KV (7d TTL, stack cut to 4096 chars); every stored field has a cleaning rule in `features/errors/server/error-store.ts`, and a field with no rule is not stored: `message`, `stack`, `url` and the user agent lose email addresses, tokens, named secrets, international and area-code phone numbers and formatted CPF numbers (`lib/log/redact.ts`); `url`, `message` and `stack` lose the queries and fragments of addresses, and stack frames keep line and column; a `message` or `stack` that arrives at its limit is cut back to the last delimiter before a possible secret, or to the secret's own name, and ends in `<cut>`; `release`, `ts`, `motion` and `digest` are stored only in their expected shape; one record per fingerprint, latest report in `errlast:*`, day index in `errday:*`, repeats counted in `errn:*`, an untagged report marked in `erruntag:*`; an invalid `release`, digest, motion or over-long `url` is dropped, not refused                         | none                         | 429 past 10 a minute per client, daily caps in the limiter table; the user agent is kept, cleaned and then cut to 500 chars; a message starting with `[smoke]` is answered ok and not stored; record write fail → 503; repeat-counter fail → 200 with a warning log; **no IP stored** (forget-exempt)                                                                                                                                                                          |
| `/api/vitals`        | POST       | `defineHandler`                 | field LCP, INP and CLS attribution from `navigator.sendBeacon` → weekly capped list `vitals:<yyyy>-W<ww>` (21d TTL, newest 6,000); each metric may carry `id` (exactly 13 random digits, anything else is dropped from the record), which the report uses to count a metric sent again once; the first beacon of a page view (`firstOfView: true`) also counts `kept` in `vitals:day:<yyyy-mm-dd>`; a strict `{"automated":true}` body counts `excluded` there under its own daily caps (`rl:vitals:auto:*`) | none                         | 429 past 30 a minute per client; body cap 2048 bytes; tags and landmarks reduced to an allow list; release a 7 to 40 char hex SHA; no Redis credentials → ok with no log; past a daily cap the route answers ok and drops the record; write failure → 503; no IP, user agent, timestamp or URL stored |
| `/api/log/forget`    | POST       | `defineHandler`                 | GDPR/LGPD erasure by `requestId`: the ask log row and every row and the turn list of its conversation (`ask:conv:<id>`, also found through `ask:conv-of:<id>` when the row is missing or not yet written, with every `conv-of` link in that set), `contact:msg:<id>` and its outbox entry | none                         | 429 past 21 an hour per client; deletes across 91 day-partitions (the 90-day TTL plus today), 100 keys per `DEL`; a lookup failure answers 503 and deletes nothing; a 10-minute `ask:forgotten:<id>` tombstone makes a later ask log write delete its own row; never returns a count |
| `/api/mcp`           | GET, POST  | `withRateLimit` + `withBodyLimit` + `mcp-handler` | read-only MCP server over stateless Streamable HTTP                                 | none                         | per-IP sliding window of 60 requests a minute on GET and POST, fail-open, `429 rate_limited` with `Retry-After`; POST bodies over 4096 bytes return 413 before parsing; subscriptions disabled; one JSON-RPC message per POST, so an array is `400 validation_failed`; a request from another site is `403 forbidden_origin` on GET and POST; GET returns 405; `maxDuration=60`                                                                                                         |

`/api/status` reports each scheduled job under `jobs`, keyed `psi-refresh`, `contact-retry` and `error-digest`, as `{ lastSuccessAt, overdue }`.
A job is overdue when its last success is older than the gap between its scheduled runs (24, 12 and 24 hours) plus 2 hours of grace.
A job with no record has `null` in both fields: unknown, not healthy.
The record `meta:job-run:<job>` lives 30 days, and a failed write is logged without failing the job.
`contactGiveUps` counts the messages the retry gave up on: ids in `contact:outbox:gave-up`, each counted for 90 days from its give-up, then removed, and dropped by erasure.
Any value above 0 is the signal, and the response carries no message data.
`jobs` or `contactGiveUps` is `null` when Redis cannot be read.

`/api/contact-retry` returns `{ ok: true, requestId, data: { sent, failed, expired, exhausted } }` with a matching `X-Request-Id` header.

Routes answer with the codes in `HTTP_STATUS` (`lib/http/http-status.ts`). The ask and contact routes read the page language from the `x-site-locale` header (`SITE_LOCALE_HEADER` in `lib/http/stream-protocol.ts`) through `localeFromRequest` (`lib/server/request-locale.ts`). An unknown value falls back to English.

Every body-reading POST route reads its body only after the rate limiter admits the request.
The `defineHandler` routes and `/api/ask` also run the cross-site check first.
It reads through `readBoundedBody` (`lib/server/read-body.ts`) and answers `413 payload_too_large` past its cap.
`defineHandler` takes the cap as `maxBodyBytes`, `/api/ask` and `/api/csp-report` read inside their handlers, and `/api/mcp` wraps `withBodyLimit` inside `withRateLimit`.

Body caps in bytes:

| Route | Cap |
| ----- | --- |
| `/api/ask` | 8192 |
| `/api/contact` | 16384 |
| `/api/log` | 32768 |
| `/api/log/forget` | 1024 |
| `/api/vitals` | 2048 |
| `/api/mcp` | 4096 |
| `/api/csp-report` | 4096 |

Every cron route and `/api/measured-revalidate` check the `CRON_SECRET` bearer through `requireCron`, which calls `isCronAuthorized` (`lib/server/cron-auth.ts`), a constant-time digest comparison. The links feed sends the YouTube key in the `x-goog-api-key` header, never in the URL.

`/api/mcp` delegates GET and POST to `createMcpHandler`.
`maxSubscriptions: 0` configures stateless operation.
Every request passes a per-IP limit (`getMcpLimit`, 60 a minute, fail-open) before the body is read, so `get_profile` is limited too.
`ask_erik` also shares the ask limits and spend budget.
The tool passes the MCP request to `askOnce`, so a client that leaves stops the model call. The stream holds that request until the answer is settled, because a collected `Request` no longer passes on an abort.
Every MCP request that passes the [edge limit](#edge-limit) logs one `api request` line from `withRateLimit`, its own 429s included.

`singleOwnMessage` in `app/api/mcp/route.ts` runs before the transport, after the rate limit and, on POST, after the body cap.
It refuses a request from another site with `403 forbidden_origin`, by the same `isForeignRequest` rule the other routes use, so a client that sends no `Origin` still passes.
It refuses a POST whose body is a JSON array, an empty one included, with `400 validation_failed`, so one request runs at most one tool.
A body that is not readable JSON goes on to the transport, which answers its own parse error.

Both tools declare `annotations`.
`get_profile` is read-only, idempotent and closed-world, so clients can skip confirmation.
`ask_erik` writes an ask-log row and calls a model.
`get_profile` also declares an `outputSchema` (`HiringProfileSchema`) and returns `structuredContent` next to the JSON text block for older clients.

`app/api/mcp/route.ts` wraps its POST in `withBodyLimit` (`lib/server/body-limit.ts`).
It checks the declared `Content-Length` and buffers at most `MAX_MCP_BODY_BYTES` (4096 bytes) before handing a bounded request to the transport.
A missing, invalid or understated length cannot bypass the byte count, and an oversized stream is cancelled before JSON parsing.
The limit fits the largest tool argument: a 500-character `ask_erik` question with six-byte JSON escapes, plus its JSON-RPC envelope.
A size rejection uses the shared error envelope with `payload_too_large`, HTTP 413 and `X-Request-Id`.
A body stream that fails before it is fully read returns `invalid_body`, HTTP 400.

## Rate limits & spend budget (`lib/rate-limit/rate-limit.ts`, `features/ask/server/budget.ts`)

`lib/rate-limit/rate-limit.ts` holds the limiter types and one table of limiters (limit, window and prefix per name), read through named getters. Each limiter is a lazy singleton over `getRedis()` from `lib/redis/redis.ts`. The module imports nothing from `features/ask`.

The limiters:

| Key             | Limit                       | Used by                                                                                       |
| --------------- | --------------------------- | --------------------------------------------------------------------------------------------- |
| `rl:ask`        | 8 / 1h                      | `/api/ask`                                                                                    |
| `rl:ask:day`    | 20 / 24h, from 00:00 UTC    | `/api/ask`, after the hourly window, so an hourly refusal does not spend it                   |
| `rl:contact`    | 3 / 10m                     | `/api/contact`                                                                                |
| `rl:contact:day`| 10 / 24h, from 00:00 UTC    | `/api/contact`, after the 10-minute window                                                    |
| `rl:mcp`        | 60 / 1m                     | `/api/mcp`, GET and POST                                                                      |
| `rl:csp-report` | 60 / 1m                     | `/api/csp-report`                                                                              |
| `rl:healthz`    | 120 / 1m                    | `/api/healthz`, `/api/status`                                                                 |
| `rl:lighthouse` | 30 / 1m                     | `/api/lighthouse`                                                                             |
| `rl:errlog`     | 10 / 1m                     | `/api/log`                                                                                    |
| `rl:errlog:day` | 500 / 1d fixed, all clients | `/api/log` (past it the route answers ok and drops the record; a failed check records anyway) |
| `rl:errlog:ipday` | 50 / 1d fixed, per client | `/api/log` (checked before the shared cap, so one client cannot spend the shared budget) |
| `rl:errsrv:day` | 100 / 1d fixed, all servers | `instrumentation.ts` (past it, or with the limiter down, the server error is logged and not stored) |
| `rl:csp-report:day` | 500 / 1d fixed, all clients | `/api/csp-report` (past it, or with the limiter down, the report is not counted) |
| `rl:vitals`     | 30 / 1m                     | `/api/vitals`                                                                                  |
| `rl:vitals:day` | 20,000 / 1d fixed, all clients | `/api/vitals` (past it the route answers ok and drops the record; a failed check records anyway) |
| `rl:vitals:ipday` | 40 / 1d fixed, per client  | `/api/vitals` (checked before the shared cap)                                                  |
| `rl:vitals:auto:day` | 5,000 / 1d fixed, all clients | `/api/vitals` automated load counts only (past it the count is dropped, the route answers ok) |
| `rl:vitals:auto:ipday` | 40 / 1d fixed, per client | `/api/vitals` automated load counts only (checked before the shared automated cap) |
| `rl:forget`     | 21 / 1h                     | `/api/log/forget` (one tab's full id list plus one slot of headroom) |

`getClientIp` (`lib/server/client-ip.ts`) reads only `x-vercel-forwarded-for` on a deployment (`VERCEL=1` or a production `NODE_ENV`). Elsewhere it reads `x-vercel-forwarded-for`, then `x-real-ip`, then the first `x-forwarded-for` entry. With no valid address it returns `'unknown'`.
Clients with no valid address share one hashed rate-limit bucket by design.
It skips a candidate that is not an IPv4 or IPv6 literal.
An IPv4 address stays as is.
An IPv6 address is reduced to its `/64` prefix, because a client owns a whole `/64`.
An IPv4-mapped IPv6 address becomes the IPv4 address.

No limiter sees that bucket.
`clientRateLimitKey` (`lib/server/rate-limit-key.ts`) hashes it with the salt first, and every client limiter takes the branded `RateLimitIdentifier` only that helper returns, so a key reads `rl:<name>:<16 hex>`.
The shared daily caps of `/api/log`, `/api/vitals`, server errors and the CSP counter each use one fixed key inside their getter.

**Server errors.** `onRequestError` in `instrumentation.ts` logs each unhandled error and then stores it through
`features/errors/server/error-store.ts`, under the same `err:*` keys as a client report. The record holds the error
name, the stack frames, the route path, the release and the digest. It never holds the message, the query string, a
header, an address or a user agent. Its fingerprint starts with `srv-`, which `/api/log` cannot produce, it carries
no `origin`, and it spends only `rl:errsrv:day`. Past that cap the record is dropped, the drop is logged and
`errcapsrv:<day>` is kept for two days, so the digest names the server cap.
Each instance writes a cap marker, `errcap:<day>` or `errcapsrv:<day>`, once per day, and tries again on the next
drop if the write fails.
Each report takes its UTC day once, before the shared cap is checked, and files the record and the marker under it.
The hook stores the record through `afterResponse` (`lib/server/after-response.ts`). Inside a request scope the write
runs in `after()`. Outside one, as for a route handler error, the platform's `waitUntil` keeps the function alive.
With neither, the hook waits for the write.

**CSP counter.** `csp:report:<day>` is a hash that lives 30 days. `reports` counts the requests, and each
`<disposition>|<directive>|<kind>` field counts violations. The directive comes from a fixed list, and the kind is
`inline`, `eval`, `own-host`, `third-party` or `unknown`. A day whose `reports` reached 500 is incomplete.

**Spend budget.** `MONTHLY_BUDGET_USD = 3`, held as nano-USD under `ask:spend:{yyyy-mm}` (32-day window). A daily slice of one twentieth ($0.15) sits under `ask:spend:day:{yyyy-mm-dd}` (2-day window), so one client cannot spend the month in a few days.

- **Reserve.** `reserveBudget(maxOutput)` (`features/ask/server/budget.ts`) adds the reservation to the month key, then to the day key.
  The reservation is `askReservationCost`: `ASK_RESERVED_INPUT_TOKENS` priced as a cache write (the dearest input class) plus the 512-token output cap priced as output.
  The input share is a worst case: `features/ask/server/input-reservation.ts` takes the system prompt length plus the 500-character question cap at three characters per token, plus 300 tokens of request framing, plus the 2,500 tokens the earlier turns of a conversation can take.
  The call rejects if either key is over budget or Redis fails, and warns at 80%.
- **Refuse.** A refusal carries a `reason`, and every one answers 503 before any model call.
  `month` says answers are paused for the month.
  `day` says the allowance is used up for today and resets at 00:00 UTC.
  `store` (Redis down or not configured) uses the `unavailable` copy and counts as `budget-store-unavailable`.
  A refused ask writes no `ask:log` row.
  It leaves an `ask refused` log line and adds to `ask:refused:{yyyy-mm-dd}:{status}`.
  A rate-limit refusal is counted once per client until the limit resets. The limiter marks the next ones as repeats, whether the shared store or the in-memory fallback answered, and they are logged and not counted.
  That memory is per server instance, so `ask:refused:{yyyy-mm-dd}:rate-limited` can count one client once on each instance. It does not count refused requests.
- **Settle.** One `AskReservation` record (the request id, the reserved amount, both keys, the IP hash of the lock it holds and the question) ends in `settleReservation(reservation, usage | 'none')` or `abandonReservation(reservation)`, or stays charged in full when nothing can be known about the usage.
  `settleReservation` prices the metered usage with `askBudgetCost` (`features/ask/server/usage.ts`, rates from `features/ask/wire/pricing.ts`: uncached input at the input rate, cache reads at 0.1x, cache writes at 1.25x, output at the output rate).
  It refunds the unused reservation on both keys from an `after()` callback, so the refund survives the end of the response.
  With no usage report, an answer the server stopped (a visitor who left, the stall limit or the request deadline) and a stream that ended before its first token are charged the reserved input, priced as a cache write, plus the text the model wrote at three characters per token. The rest of the output share is refunded.
  A provider error that followed output, an output guard stop and a finished answer whose usage never arrived keep the whole reservation.
  An upstream failure that produced no output refunds the whole reservation.
- **Abandon.** `abandonReservation` refunds the reservation and releases the identical-question lock. The route calls it when the stream cannot start, and when the request is cancelled before the model call.

`checkIdenticalQuestion(ipHash, q)` (`features/ask/server/dedup.ts`) is a 60s `SET NX EX` dedup and fails open. A question with a `conversationId` releases it once a completed turn is written, so there the same words are a duplicate while the first send is in flight, and for the rest of the 60 seconds after a refused or withheld answer.
`releaseIdenticalQuestion` takes the request id and deletes the key only while that request holds it. It runs when a budget refusal or a stream that could not start left the visitor without an answer. It also deletes it when the answer did not arrive whole: a provider error or a timeout at any point, or a visitor who left. The lock stays after a complete, truncated, refused or withheld answer.
An answer that did not arrive whole releases the lock without waiting for its usage or for the stored exchange.
Preflight releases the lock after a refused reservation, which `reserveBudget` has already refunded.

### Edge limit

A rate limit rule in the Vercel firewall covers every path under `/api/`: 100 requests per 60 seconds from one IP address, in a fixed window.
The rule lives in the firewall configuration of the project, not in this repository.
Past the limit the edge answers 429 with a plain text body and no function runs, so the app logs nothing.

- One count covers all `/api/` paths together, on every deployment of the project: requests to a preview count against production too. Each Vercel region counts on its own.
- The route limits above still apply to every request the edge lets through. They are the routes' own and kept in Redis. The edge limit does not depend on Redis.
- A route limit under 100 a minute, or over a longer window, is met first by a caller of that route alone.
- `/api/healthz` and `/api/status` allow 120 a minute, more than one edge window. A steady caller meets the edge first. Only a burst that spans two edge windows reaches the route limit.

## Integrations

```mermaid
flowchart LR
    routes["app/api/** handlers"] --> defh["defineHandler / lib"]
    defh --> redis[("Upstash Redis<br/>rl:* · ask:spend:* · ask:log:* · ask:conv:* · ask:turns:* · ask:conv-of:* · ask:forgotten:* · ask:dedup:* · ask:guard:* · ask:refused:* · errcap:* · errcapsrv:* · err:* · errlast:* · erruntag:* · errday:* · errn:* · csp:report:* · errseen:* · contact:msg:* · contact:outbox* · vitals:* · meta:* · lh:scores:* · lh:metrics:* · ask:eval:latest · city:snapshot")]
    ask["/api/ask pipeline (features/ask)"] --> gw["Vercel AI Gateway<br/>anthropic/claude-haiku-5.5<br/>ephemeral prompt cache"]
    ask --> redis
    mcp["/api/mcp (mcp-handler)"] -->|"ask_erik: askOnce, in process"| ask
    linkpages["/links · /links/en"] --> links["features/links/server/feed.ts: cached feed"]
    links --> youtube["YouTube uploads playlist paging via Data API; RSS fallback"]
    contact["/api/contact"] --> resend["Resend (contact + cron alerts)"]
    contact --> redis
    retry["/api/contact-retry"] --> redis
    retry --> resend
    publish["GitHub City Refresh"] -->|publish| redis
    version["GET /api/city/[version]"] --> editions["Cached city editions"]
    editions --> redis
    editions --> fallback["public/city.json"]
    hook["instrumentation.ts onRequestError"] --> redis
    digest["/api/error-digest"] --> redis
    digest --> resend
    psicron["/api/psi-refresh"] --> psi["Google PageSpeed Insights"]
    psicron --> redis
    psicron --> resend
    layout["app/_composition/RootShell.tsx"] -.VERCEL=1.-> rum["Vercel Web Analytics"]
```

| Service                                          | Env vars                                                                                             | Role                                                                                                                                                                                        | Failure mode                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vercel AI Gateway** (`ai` SDK v7 `streamText`) | `AI_GATEWAY_API_KEY` or Vercel OIDC | `/api/ask` LLM; model string `anthropic/claude-haiku-5.5`; ephemeral cache via `providerOptions.anthropic.cacheControl` on `instructions`; `maxOutputTokens=512`; telemetry records no inputs or outputs | a provider error reaches `onError` and the route ends the stream with the sentinel; layered timeouts |
| **Upstash Redis**                                | `UPSTASH_REDIS_REST_URL/TOKEN` or `KV_REST_API_URL/TOKEN` (`Redis.fromEnv()`, `hasRedisCredentials`) | stateful keys: rate limits, budgets, logs, contact audit and outbox, PSI freshness, LH cache, city snapshots                                                                                                | rate limiting and dedup fail open (contact and ask limits fall back to a per-instance count on outage); budget reservation fails closed with 503; contact audit/outbox writes fail closed with 502; error-log, vitals and erasure writes answer 503                                                                                                                                                                                                                                                                                           |
| **Resend**                                       | `RESEND_API_KEY`                                                                                     | contact delivery shared by submission and retry via `features/contact/server/delivery.ts`; an alert email when a PSI strategy fails three runs in a row (`meta:psi-consec-failures:{strategy}`); the daily client error digest and city alerts                                                                      | contact errors, missing key and 10s timeout → 202 `queued` after outbox persistence; only acceptance returns 200                                                                                                                                                                                                                                                                                                        |
| **YouTube RSS / Data API** | optional `YOUTUBE_API_KEY` | cached latest videos (Shorts excluded), history and channel statistics for both link pages | With a key, the uploads playlist is paged (up to four pages of 50) until six regular videos are collected, then the RSS feed when the API cannot be read. Without a key the feed is the newest 15 RSS entries, so a Shorts-heavy channel can leave a short history. Shorts are dropped by their `/shorts/` URL and, with a key, by a duration of 180 seconds or less. A failed enrichment keeps the listed videos |
| **Google PSI**                                   | `PSI_API_KEY`                                                                                        | live Lighthouse scores for the perf section                                                                                                                                                 | 8s req timeout → fallback; 45s cron timeout                                                                                                                                                                                                                                                                                                                                                                             |
| **Vercel Cron**                                  | `CRON_SECRET` Bearer                                                                                 | daily PSI refresh at 03:00 UTC, contact retry at 04:00 and 16:00 UTC and the error digest at 05:00 UTC                                                                                                                               | 401 on missing/wrong secret; contact retries at most 3 times while under 24 hours old                                                                                                                                                                                                                                                                                                                                              |
| **Vercel Web Analytics**                         | none                                                                                                 | visit counting                                                                                                                                                                              | client SDK; gated on `VERCEL=1`                                                                                                                                                                                                                                                                                                                                                                                         |
| **UptimeRobot** (external monitor, free plan) | none | three monitors: `/api/healthz` every 5 minutes, and two hourly keyword monitors on `/api/status` | email alert when the health check fails, when the status body holds `"overdue":true`, or when it lacks `"contactGiveUps":0`; [how to prove each alert](./handbook/review-merge-release.md#proving-the-alerts) |

Alerts about the production site reach the owner in three ways.
UptimeRobot sends an email when one of its monitors fails.
The smoke workflow opens the GitHub issue "Production smoke test found a problem" and closes it after a run that passes every check.
The app sends email through Resend: the daily client error digest, a notice when a PageSpeed strategy fails three or more runs in a row, and a notice about unreadable or stale city data.
The contact cron checks city data when delivery leaves enough time. It measures 36 hours from the end of the last covered day in São Paulo and uses a daily UTC mail key.
An absent Redis key uses the committed file's date. An unreadable value triggers an alert. If Redis is unreachable the cron logs the failure and leaves the check for the next run.
[Proving the alerts](./handbook/review-merge-release.md#proving-the-alerts) has the steps to test the monitors, the smoke issue, the digest and the contact email, but none for the PageSpeed notice.
The scheduled rollback rehearsal, mutation run and dependency resolution probe each open a GitHub issue of their own on a failure.

## The AI subsystem (`features/ask/**`)

| File                | Purpose                                                                                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preflight.ts`      | `preflightAsk`, in this order: kill switch, cross-site and origin check, client key, rate limit, content type, bounded body read, parse (question, `locale`, optional `conversationId`, a UUID or 400), injection gate, duplicate check, budget reservation, and the injection gate again over the earlier questions and answers of the conversation (the history read runs beside the last two). It returns the rejection `Response` or an `AskContext`. Error copy comes from `content/ask-errors.ts` in the page locale, or in the body `locale` once the body is parsed |
| `stream.ts`         | `createAskStream` and `startAsk`. The stream is split over `stream-answer.ts` (model call, deadline and watchdog), `stream-encoding.ts` (wire bytes) and `stream-settlement.ts` (budget settlement, log write, metrics) |
| `word-hold.ts`      | `createWordHold`: holds the trailing word so a capped or guard-aborted answer ends on a whole word before the notice |
| `model.ts`          | `ASK_MODEL` single source of truth (route + eval import it)                                                                                                                                    |
| `limits.ts`         | `ASK_MAX_QUESTION_CHARS` (500), `ASK_MAX_OUTPUT_TOKENS` (512) and the answer length targets the prompt states                                                                                         |
| `conversation.ts` | the window over the earlier turns (6 turns, 2,500 tokens, whole turns) and `buildAskMessages`, the message array the model receives; the eval builds it the same way |
| `conversation-history.ts` | `readHistory`, the turns of a conversation within 500 ms, empty when the store does not answer; `setTurnReader` lets the eval supply its own |
| `deadline.ts` | `withinMs`, a promise with a time limit |
| `token-estimate.ts` | `estimateTokens`, three characters per token |
| `input-reservation.ts` | `ASK_RESERVED_INPUT_TOKENS` (the worst-case input estimate used for the budget reservation) and `askReservationCost` (its worst-case price in budget units)                                                              |
| `system-prompt.ts`  | composes `SYSTEM_TEXT` from a hand-written narrative and live `content/*` data. Most facts come from `content/ask-facts.ts`, formatted by `ask-fact-format.ts` and `employment-format.ts`. The education and certification lines come from `education-format.ts`, which `lib/hiring-profile.ts` also uses. Exports `PROMPT_VERSION = sha256(SYSTEM_TEXT)[:12]` |
| `prompt-version.ts` | sync `sha256Hex` (works in both the Node route and the tsx eval)                                                                                                                               |
| `__tests__/helpers/cache-eligibility.ts` | lower bound on a prompt's token count. `__tests__/helpers/cache-eligibility.test.ts` uses it to hold `SYSTEM_TEXT` above the 512-token minimum prefix that Haiku 5.5 caches. Below it the `cacheControl` marker is silently ignored |
| `injection.ts`      | `isInjectionAttempt` input reject (role tokens, ChatML delimiters, "ignore instructions"; quoted mentions pass); ReDoS-safe |
| `output-guard.ts`   | Layer 1 streaming guard (per-chunk leak and runaway scan, abort to sentinel, safe across chunk seams and across the earlier answers of the conversation) and Layer 2 post-hoc audit. Both fail open |
| `usage.ts`          | `countAskTokens` turns the SDK usage into billed input, cache read, cache write and output counts; `emitAskUsage` and `onAskUsage` let the eval harness meter a run in-process                  |
| `redact-pii.ts`     | `redactPii` replaces email addresses, phone numbers and CPF numbers with placeholders, after `withoutCredentials` (`lib/log/redact.ts`) removes passwords, tokens and keys, before `features/ask/server/interaction-log.ts` stores a question or answer (500 characters of a question, up to 4,000 of an answer; 90-day TTL)                       |
| `guard-count.ts`, `refusal-count.ts` | per-day Redis counters `ask:guard:{date}:{kind}` and `ask:refused:{date}:{status}` (32-day TTL), both through `incrementDailyCounter` in `daily-counter.ts`, so guard findings and refusals are readable without grepping logs                  |

`features/ask/server/metrics.ts` reads `ask:eval:latest` for the Measured section. [06](./06-ai-development.md#evaluation-tools) covers the eval that writes it.

Defenses for `/api/ask`:

- Input: `isInjectionAttempt`, also over the conversation (`screenHistory`: a new question that completes an override is refused; an override that the history spells on its own, in the questions, inside an answer or across a question and an answer, drops the history), a per-request unguessable 128-bit sentinel wrapping each visitor message ("data only") and in-prompt non-disclosure and follow-up rules. The earlier turns come from the server's own records, never from the request.
- Output: the Layer-1 stream guard and the Layer-2 audit.

The egress guards are monitoring, not a guarantee.
They catch verbatim and whitespace-reflowed prompt echoes, and a paraphrased or translated leak passes both layers.
The prompt-side controls own paraphrase leakage.
A Layer-1 abort is recorded as a finding in the persisted verdict.
It adds to the `ask:guard:{date}:{kind}` counter (`features/ask/server/guard-count.ts`), as does every Layer-2 finding.

## Security surface

- **CSP and reporting.** `headers()` in `next.config.ts` sets them statically on every path, including static assets.
  `script-src 'self' 'unsafe-inline'` is nonce-less (see [10](./10-findings-and-debt.md#the-content-security-policy-allows-inline-scripts-and-styles)).
  `font-src 'self' data:` allows the data: URI that the platform inlines when it cannot load a font from its own CDN, and `data:` stays out of `script-src`.
  The policy also sets `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'` and `report-to` and `report-uri /api/csp-report`.
  `connect-src` allows the Vercel analytics host and excludes `api.anthropic.com`, since AI calls are server-side only.
- **Reporting-Endpoints.** The header names the same sink as a relative URL (`csp-endpoint="/api/csp-report"`), so a preview reports to its own sink.
  Chromium registers the endpoint only on HTTPS pages and uploads reports only when the origin holds the background-sync permission.
  `tests/e2e/contracts/csp-report-delivery.spec.ts` grants it on a local HTTPS front.
- **Report-only probe.** `Content-Security-Policy-Report-Only` is `connect-src 'self'`, `script-src-attr 'none'`, `style-src-elem 'self'`, `style-src-attr 'unsafe-inline'` and the two reporting directives.
  `disposition: report` with `effectiveDirective: connect-src` means a request went to a host the probe would refuse, such as the Vercel analytics hosts.
  `disposition: report` with `script-src-attr` means an inline event-handler attribute, and with `style-src-elem` an inline `<style>` element; the enforced policy allows both, and enforcing the probe would block them.
  A Playwright screenshot in WebKit also raises a `style-src-elem` report, which [lesson 67](./handbook/lessons.md) explains.
  `style-src-attr` is in the probe at the enforced value, so it is expected to stay silent.
  Every other directive reports only with `disposition: enforce`.
  `tests/e2e/contracts/csp-report-only-delivery.spec.ts` forces a `connect-src` violation, and `tests/e2e/contracts/csp-inline-surface.spec.ts` loads its route list in Chromium and WebKit and fails on any violation. Only the Chromium pass scrolls each page, and it opens the menu on the two home pages.
- **Static headers.** COOP `same-origin`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation, payment, usb, serial off) and HSTS (`max-age=63072000; includeSubDomains`, no preload token).
  They sit in the same `headers()` rule as the CSP.
  A second rule sends `Cross-Origin-Resource-Policy: same-origin` on `/_next/static` only, so public files, the OG image and `/api/erik.json` stay embeddable.
- **Kill switch `ASK_ENABLED`.** The first check in `preflightAsk`. The route serves only for `true` (trimmed, any case) or an unset or blank value; every other value answers 503, and an unknown value logs one warning. See [10](./10-findings-and-debt.md#the-kill-switch-accepts-one-on-value) for the values.
- **IP hashing (`lib/server/ip-hash.ts`).** `SHA-256(ip + salt)[:16]`.
  The salt is `DEPLOY_SALT` when set, else an auto-generated 32-byte base64 value in prod (`meta:deploy-salt`, SETNX), and the literal `'portfolio'` only outside prod.
  A request waits at most 500 ms for the shared salt. Past that, or when the read fails, the instance draws a random salt that stays in its memory and retries the shared one after 30 seconds.
  Under an instance salt the same address gets a different key on each instance, so shared limits and ask deduplication are per instance until the shared salt is read, and counters start again when it is.
  The hash is the rate-limit and duplicate-question key and is never stored in a record, so a salt change restarts every limiter window.
- **API review.** `.claude/rules/api-boundary.md` is the guidance for API, rate-limit and header edits. No hook blocks a push on a review. The hard gates are the API behavioral tests and the Semgrep findings baseline. The `CodeQL` check is required on `main`.
