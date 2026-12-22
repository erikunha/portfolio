# Rendering & Data Flow

> Routing tree, the RSC/PPR rendering pipeline, and end-to-end data flows with sequence diagrams. This is the doc that explains _how a request becomes pixels_ and _how a user action becomes a persisted effect_.

## Routing tree

Three views make up the routing tree.

The shared shell renders both root layouts; the English group carries the home, reading, links and error routes:

```mermaid
flowchart TD
    shell["app/_composition/RootShell.tsx (RSC)<br/>fonts · JSON-LD · motion bootstrap · Vercel RUM"]
    layout["app/(en)/layout.tsx · html lang en-US"]
    layoutPt["app/(pt)/layout.tsx · html lang pt-BR"]
    shell --> layout
    shell --> layoutPt
    layout --> home["/ -> app/_composition/SiteHome.tsx (RSC, SSG+PPR)"]
    layoutPt --> homePt["/pt -> app/_composition/SiteHome.tsx (RSC, SSG+PPR)"]
    layout --> cv["/cv -> app/(en)/cv/page.tsx"]
    layout --> summary["/summary -> app/(en)/summary/page.tsx"]
    layout --> linksEn["/links/en -> localized RSC + cached YouTube feed"]
    layout --> errors["error.tsx -> route error recovery"]
    layout --> nf["unmatched address (404) -> app/(en)/[...missing]/not-found.tsx"]
    app["app/sitemap.ts"] --> sm["/sitemap.xml"]
    globalError["global-error.tsx -> replaces the root layout on root failure"]
```

The design-system layout hangs off the English group. Its routes:

```text
/design-system                          layout.tsx
├── /design-system                      page.mdx
├── tokens
├── components
├── enforcement
├── changelog                           git-generated
├── foundations/{colors,typography,spacing-borders}
└── primitives/*                        twelve component pages
```

`_components/ds-nav.ts` holds the page tree, the pager and the sitemap entries. The index page composes two parts:

```mermaid
flowchart LR
    page["design-system/page.mdx (index)"] --> toc["OnThisPage"]
    page --> opinion["DesignSystemOpinion"] --> takes["content/hottest-takes.ts"]
```

The pt-BR group mirrors the English one.

```mermaid
flowchart TD
    layoutPt["app/(pt)/layout.tsx · html lang pt-BR"]
    layoutPt --> ptReading["/pt/cv · /pt/summary -> app/(pt)/pt/"]
    layoutPt --> linksPt["/links -> localized RSC + cached YouTube feed"]
    layoutPt --> errorsPt["error.tsx -> route error recovery"]
    layoutPt --> nfPt["unmatched /pt address (404) -> app/(pt)/pt/[...missing]/not-found.tsx"]
```

API handlers in `app/api/**` sit outside both route groups.

```mermaid
flowchart LR
    subgraph api["API handlers"]
    api1["POST /api/ask (streaming)"]
    api2["POST /api/contact (defineHandler)"]
    api3["GET /api/healthz"]
    api13["GET /api/status (PSI freshness)"]
    api4["GET /api/psi-refresh (cron)"]
    api5["POST /api/csp-report"]
    api6["GET /api/erik.json"]
    api7["GET /api/lighthouse"]
    api8["POST /api/log · POST /api/log/forget · POST /api/vitals"]
    api9["GET · POST /api/mcp (stateless handler; POST body limit 4096 bytes)"]
    api10["GET /api/contact-retry (cron, twice a day)"]
    api11["GET /api/error-digest (cron, daily)"]
    api12["POST /api/measured-revalidate (CRON_SECRET bearer, on demand)"]
    end
```

The user-facing routes are `/`, `/summary`, `/cv`, `/links`, `/links/en` and the pt-BR twins `/pt`, `/pt/cv` and `/pt/summary`, alongside the design-system pages listed in `ds-nav.ts`, metadata routes and the API cluster.
`app/sitemap.ts` lists every page with its language alternates and a `lastmod` read from the committed ledger `app/_lib/sitemap-lastmod.json` (`pnpm generate:lastmod`); `robots.txt`, `llms.txt`, `.well-known/agent.json`, `.well-known/security.txt` and `og.png` are static files in `public/`.
Home sections use the client `ErrorBoundary` component; its default fallback is a bordered box that keeps the island's `minHeight` (`--eb-min-height`), and decorative islands (CRT overlay, Matrix rain) pass `fallback={null}` and render nothing.
The English and pt-BR routes live in two route groups, `app/(en)` and `app/(pt)`, each with its own root layout that sets `<html lang>` and renders `app/_composition/RootShell.tsx`.
A navigation between the groups, such as the language switch, is a full document load.
App Router failures also have `app/(en)/error.tsx`, `app/(pt)/error.tsx` and `app/global-error.tsx`; there is no `loading.tsx`/`template.tsx`.
Each group's `[...missing]/page.tsx` renders `features/errors/ui/ErrorPages/MissingRoute.tsx`, which calls `notFound()` inside a `Suspense` boundary whose fallback is the 404 page, so the first bytes carry the page, the group's `<html lang>` and status 404; a `notFound()` outside a boundary prerenders Next's empty error shell instead.

## Terminal sections and navigation

`content/section-registry.ts` defines nine navigation destinations: Home (`bio`), About, Projects, Career, Interactive shell, Measured, Opinions, Guitar and mixer, and Contact.
It holds the nine in one keyed table and derives the ids, icons, screen reader labels and navigation order from it; a section's order is its position in the table.
`content/section-labels.ts` exposes those labels and adds the scroll region labels; each module header shows its section label as a visible name beside the icon.

The JSX order in `app/_composition/SiteHome.tsx` is Hero, About, Shell, Measured, Projects, GitLog, HottestTakes (with Unknowns nested inside), Guitar (the guitar rig with the DAW mixer below it) and Contact.
Footer follows `PageMain` as its sibling.
No CSS `order` reorders a top-level section, so the page reads in this order at every width; the navigation order in the registry is independent of it.

About contains Whoami, Now, Responsibilities, Stack and retry-code panels.
Responsibilities and retry code are named keyboard scroll regions inside About.
Projects contains its receipts.
Career contains certification, education and community tag groups.
Measured contains independent ASK, desktop PSI and mobile PSI reads.
These nested groups do not become separate navigation destinations.

Every page renders through `SiteShell` (composed in `app/_composition` and wrapped by each route), which builds `AppShell` (see `ARCHITECTURE.md` section 3). A pre-paint inline script sets `body[data-motion]` from `localStorage('erik.motion')`; anything but `off` means on, whatever the operating system asks.

## The rendering pipeline (RSC + PPR)

`cacheComponents: true` turns on Partial Prerendering. In this codebase the pages prerender whole:

```mermaid
flowchart LR
    build["Build or revalidation:<br/>prerender the shell and run the use cache reads"] --> cdn["CDN serves one finished HTML document"] --> hydrate["Browser hydrates the chrome and the islands"]
```

1. `next.config.ts` `headers()` puts the CSP, the report-only probe and `Reporting-Endpoints` on every response as static headers.
2. The prerendered shell holds the `AppShell` chrome, the Hero (outside Suspense) and the above-the-fold sections.
3. The rest of the home is prerendered too: the ask and PageSpeed reads are `use cache` components filled while the page renders, so the CDN serves one finished document and no part of it waits on a request-time read.
4. The browser hydrates the chrome and the client islands:
   - the contact form and the shell load through `React.lazy` inside `LazyIsland`, already server-rendered;
   - the timezone panel loads through `React.lazy` near the viewport;
   - Matrix Rain loads through `next/dynamic` with `ssr: false`;
   - the footer islands mount directly.

Routes that must stay static: `/`, `/pt`, `/cv`, `/summary`, `/links`, `/links/en`, `/pt/cv`, `/pt/summary` and the `/design-system` layout export `ensureStatic = 'navigation'`.
Next then fails the build if the route reads `connection()`, `cookies()`, `headers()` or uncached data, so request-time rendering cannot return unseen.
`__tests__/meta/ensure-static-routes.test.ts` lists the guarded files.

The terminal home is fully prerendered.
Separately, `features/links/server/feed.ts` uses `use cache` and `cacheLife` for the YouTube feed: stale after 900 seconds, revalidate after 3,600 seconds, expire after 86,400 seconds.
Without `YOUTUBE_API_KEY` the loader reads the RSS feed's newest 15 uploads and drops Shorts by their `/shorts/` URL.
With the key it pages the channel uploads playlist (up to four pages of 50) until six regular videos are collected (the featured video and the five history rows), dropping Shorts by URL and by a duration of 180 seconds or less, and keeps the first six regular videos; when the API cannot be read the loader falls back to the RSS feed, where the key still applies the duration filter.
`LinksPage` awaits that feed and falls back to `EMPTY_FEED` on failure.
An empty result shortens its own cache life (stale 30 seconds, revalidate 60 seconds, expire 300 seconds), so a transient upstream outage is retried within a minute and does not stay for an hour; the page then says the list did not load, not that the channel has no videos.

## End-to-end data flow #1 - page render (read path)

```
build time:  content/*.ts imported -> Zod parse (gate) -> typed data baked into RSC output
eval run:    evals/ask/runner.ts -> Redis ask:eval:latest
build:       AiMetricsData / PerfData read Redis inside use cache -> page revalidates on the shortest cacheLife
psi cron:    /api/psi-refresh stores scores -> revalidateTag(measured:psi-scores, 'max')
on demand:   POST /api/measured-revalidate?target=ask|psi|all -> revalidateTag per tag, no Redis (ask-eval.yml, measured-refresh.yml)
request:     static headers -> cached static document -> client hydrates islands
```

The content layer is build-time: static copy is already in the prerendered output.
Measured reads live data through `features/ask/server/metrics.ts` and `features/measured/server/lighthouse-scores.ts`.
PSI uses its Redis cache and may fetch PageSpeed Insights when the cache is missing.
Those reads run while the page renders, at build and at each revalidation, never per view.
`POST /api/measured-revalidate` (the `CRON_SECRET` bearer) expires the `measured:ask-eval` or `measured:psi-scores` tag on demand, so a finished eval shows without waiting for the daily revalidation; it reads and writes no Redis.
Projects does not read the user agent or wait on live data.

## End-to-end data flow #2 - `/api/ask` (the streaming AI feature)

Transport is **plain `fetch` reading a raw `ReadableStream` of `text/plain`** - not SSE, and the AI SDK runs server-side only.

The sequence runs in four parts, with the same participants throughout.

First the preflight chain - everything that has to pass before the model is called:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask (preflight, stream)
    participant RL as lib/rate-limit

    U->>R: POST /api/ask { question }
    R->>R: ASK_ENABLED kill-switch (503 unless true or unset)
    R->>R: isForeignRequest: Sec-Fetch-Site not same-origin or none, or a foreign Origin (403)
    R->>R: clientRateLimitKey(req)  (salted hash of the IP bucket)
    R->>RL: getAskLimit().limit(ipHash)  (8/h, per-instance fallback on outage, 429 + Retry-After)
    R->>R: content type must be application/json (415)
    R->>R: readBoundedBody (8 KiB, 413 payload_too_large)
    R->>R: parse + validate (question and locale - trim, model sees <=500 chars)
    R->>R: isInjectionAttempt reject (400)
```

Then the dedup check, the budget reservation and the sentinel:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask (preflight, stream)
    participant D as features/ask/server/dedup
    participant B as features/ask/server/budget

    R->>D: checkIdenticalQuestion (60s dedup, 429)
    R->>B: reserveBudget(512)
    Note over R,B: 503 when a cap is spent or the store is down, and the dedup lock is released
    R->>R: mint 128-bit sentinel, wrap question as data-only
```

Then the model call and the streaming loop, with the egress guard on every delta:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask (preflight, stream)
    participant G as features/ask/server/output-guard (Layer 1)
    participant AI as Vercel AI Gateway (Haiku)

    R->>AI: streamText(model=ASK_MODEL, instructions: system + cacheControl ephemeral)
    loop each delta (raced vs 15s watchdog)
        AI-->>R: text chunk
        R->>G: Layer-1 egress scan (leak markers / 4000-char runaway)
        alt leak/runaway
            G-->>R: abort -> append STREAM_ERR_SENTINEL
        else provider failure, interrupted finish or 30s deadline
            R-->>U: append STREAM_ERR_SENTINEL with the interrupted message
        else finishReason content-filter (model refusal)
            R-->>U: append STREAM_ERR_SENTINEL with REFUSAL_PREFIX and the refused message
        else clean
            R-->>U: enqueue chunk
        end
    end
```

And finally the client-side rendering and the server-side settlement:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask (preflight, stream)
    participant KV as Upstash Redis

    U->>U: parseStreamChunk per chunk, rAF-coalesced setStreamingText
    R->>KV: after(): settleReservation refunds the unused part
    R->>KV: after(): Layer-2 audit, ask-log write (redact, then cut), ask:conv:{id} index, guard counters
    U->>U: finalize() -> commit answer (or error line) into history
```

**Client-side rendering.** The streamed text lands in an isolated `streamingText` state and is flushed at most once per animation frame (`requestAnimationFrame`), so chunks within one frame share a state update.
Each chunk is parsed once; the frame callback and the stop path reuse that result.
The state lives in `useAskStream` and is read by `InteractiveShell`, whose component renders again when it changes; the text is displayed in a dedicated span.
The Hero boot loop does the opposite and mutates `textContent` directly with no React state (see doc 04).

**Server timeouts.** 30s whole-request `AbortSignal`, 15s mid-stream watchdog, 1s usage-resolve.
A reader that cancels mid-answer (tab closed, navigation) aborts the upstream call and still runs settlement and the ask-log write from `after()`, with status `aborted`; before the first token the output share of the reservation is refunded.
The shell client gives up after 15s with no token (idle timer, re-armed on every chunk) and offers a retry.
The contact form and the shell's forget actions post through `lib/http/post-json.ts`, which aborts after 20s (body read included); the abort lands in the generic failed-send alert and the fields unlock.
If usage cannot be resolved, the spend budget keeps the reservation.
If Redis fails during the reservation, `/api/ask` returns 503 rather than answer without a spend cap.
The rate limiters and dedup fail open, except the contact and ask limiters: when the shared one throws or times out, each server instance enforces the same limit in memory. That bounds abuse during an outage and is not a global quota ([ADR 0025](./adr/0025-rate-limit-fallback.md)).

## End-to-end data flow #3 - `/api/contact` (the write path via `defineHandler`)

The sequence runs in three parts, with the same participants throughout.

First the intake: the cross-site check, the rate limit, the content type, the bounded body, the schema and the honeypot - all before any work is done:

```mermaid
sequenceDiagram
    participant F as ContactForm (client)
    participant H as defineHandler (lib/server/route.ts)

    F->>H: POST /api/contact { name, email, message, field_company }
    H->>H: isForeignRequest (403 forbidden_origin)
    H->>H: clientRateLimitKey(req)  (503 if the salt is unreadable)
    H->>H: getContactLimit().limit(ipHash)  (3/10m, BEFORE the body is read, per-instance fallback on outage)
    H->>H: content type must be application/json (415)
    H->>H: readBoundedBody (16 KiB, 413 payload_too_large)
    H->>H: JSON.parse (400 invalid_json)
    H->>H: ContactSchema.safeParse (400 validation_failed)
    H->>H: honeypot field_company? -> jittered fake-200
```

Then the durability-first write and the delivery attempt:

```mermaid
sequenceDiagram
    participant F as ContactForm (client)
    participant H as defineHandler (lib/server/route.ts)
    participant KV as Upstash Redis
    participant RS as Resend

    H->>KV: write contact:msg:* (durability-first)
    alt KV fails
        H-->>F: 502 storage_unavailable
    else KV ok
        H->>RS: sendContactMessage (10s race)
        alt Resend accepts
            H-->>F: 200 { ok: true, requestId }
        end
    end
```

And the other branch of the delivery attempt - Resend errors, times out or the key is missing, so the message goes to the outbox:

```mermaid
sequenceDiagram
    participant F as ContactForm (client)
    participant H as defineHandler (lib/server/route.ts)
    participant KV as Upstash Redis

    alt Resend error, timeout or missing key
        H->>KV: enqueue id by receivedAt, attempts = 0
        alt outbox saved
            H-->>F: 202 { ok: false, requestId, error: { code: queued, message } }
            F->>F: show saved, not delivered yet + LinkedIn link
        else queue state unknown
            H-->>F: 502 delivery_unavailable
        else outbox full or id confirmed absent
            H->>KV: discard message only if still absent from queue
            alt id now pending
                H-->>F: 202 queued
            else discarded or cleanup failed
                H-->>F: 502 delivery_unavailable
            end
        end
    end
```

The ordering is a security property.
Refuse cross-site requests first.
Hash the IP so no limiter key holds the raw address.
Rate limit and bound the body before reading it.
Validate before the work.
Touch storage only for requests that pass.
Every response carries `X-Request-Id`.
See doc 05 for the full `defineHandler` contract and the other routes.

`/api/contact-retry` runs at 04:00 and 16:00 UTC (`0 4 * * *` and `0 16 * * *`). [`ARCHITECTURE.md`](../ARCHITECTURE.md) describes its checks and limits. The success response is `{ ok: true, requestId, data: { sent, failed, expired, exhausted } }`, with a matching `X-Request-Id` header.

## Request lifecycle summary (every request)

```mermaid
flowchart LR
    e["Edge"] --> n["next.config.ts static headers<br/>CSP + Reporting-Endpoints · COOP · XFO · HSTS · nosniff"]
    n --> route{route type}
    route -->|page| ppr["prerendered document from the CDN"]
    route -->|api| handler["defineHandler or bespoke streaming handler"]
    handler --> failopen["rate limits fail open, contact and ask keep a per-instance limit; ask budget reservation fails closed<br/>defineHandler responses carry X-Request-Id"]
```
