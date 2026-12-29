# Architecture Overview

> High-level architecture, repository structure, layers, dependency graph, routing tree, rendering pipeline and end-to-end data flows. Read root `ARCHITECTURE.md` for the system design and trade-offs.

## Request model

A request hits Vercel's edge, receives the static security headers from `next.config.ts` (CSP and reporting included), and is served by Next.js, which renders React Server Components (RSC, components that run only on the server).
The page `/` is partially prerendered (PPR).
A static shell (the chrome and the Hero) is prerendered, and the ASK and PSI reads are `use cache` components, each in its own `<Suspense>` boundary, filled while the page prerenders.
Both home pages also read the GitHub snapshot through `cityEditions` before rendering `SiteHome`.
The CDN serves one finished document.
Client islands hydrate for chrome, animation and interaction.

Section content comes from typed, build-validated `content/*.ts` modules.
A few `/api/*` handlers form a thin BFF (backend for frontend: one server layer that shapes calls to outside services for this site) over Upstash Redis, Resend, the Vercel AI Gateway and Google PageSpeed Insights (PSI).
Rate limiting and dedup fail open, except the contact and ask limits, which fall back to a per-instance in-memory limit when the shared limiter throws or times out ([ADR 0025](./adr/0025-rate-limit-fallback.md)).
Each instance counts alone, so this bounds abuse during an outage and is not a global quota.
The `/api/ask` budget reservation fails closed.
A contact message the store cannot take is still sent, with no stored copy, up to 20 times in 24 hours per instance.
Stored messages stay queued when delivery fails.

## Architectural layers

```mermaid
flowchart LR
    edge["Edge<br/>next.config.ts"] --> pres["Presentation<br/>features · components · design-system"]
    pres --> content["Content<br/>content/*.ts · Zod schemas"]
    pres -->|"/api/* fetch"| bff["BFF<br/>app/api · features/*/server · lib"]
    bff --> ext[("External services")]
```

| Layer | What lives there |
| --- | --- |
| Edge | `next.config.ts` sets every security header (CSP, reporting endpoints, COOP, HSTS and the rest) as a static header, plus PPR and MDX. |
| Presentation | `app/_composition/SiteHome.tsx` is the composition root. `features/home/**/ui` holds the RSC sections; `app/_composition/ShellSection` and `app/_composition/AiMetricsSection` compose features, so they live beside `SiteHome.tsx`; client islands live in `client/` directories and `.client.ts(x)` files; `design-system/**` holds reusable primitives. |
| Content | `content/*.ts` typed modules, the Zod registry `content/schemas.ts`, and `content/_validate-client-content.ts`, the parse site for client-imported content. |
| BFF | `app/api/**` route handlers, the `defineHandler` envelope in `lib/server/route.ts`, and the shared server core in `lib/` (rate limit, Redis, env, mail). The ask, contact, links, measured and error-digest server code is in `features/*/server`. Server sections also read `lib` directly for measured data. |
| External services | Upstash Redis, Vercel AI Gateway, Resend, Google PageSpeed Insights and the YouTube Data API (through `features/links/server/feed.ts`). |

**Layer ownership boundaries (who may import whom):**
- `content/*` holds typed data, schemas and shared presentation metadata. Server sections and client islands import different modules to control browser dependencies.
- `design-system/*` primitives use React and shared class utilities. Code outside `design-system` imports them through the public barrel or a component folder `index.ts`, such as the one of `Field`.
- `lib/**` is the server/BFF core. `lib/**/*.client.ts(x)` and browser helpers such as `lib/dom/` and `lib/motion/` are the exception (client-side).
- `app/api/*` handlers depend on `lib` and on `features/*/server`. The MCP adapter in `lib/agent/mcp-tools.ts` imports only `lib`: `app/api/mcp/route.ts` passes it `askOnce` (`features/ask/server/ask-once.ts`), `ask_erik` calls it, and it drives the shared `startAsk` (`features/ask/server/stream.ts`) in process.
- Biome `noRestrictedImports` overrides enforce the direction: `lib` imports neither `app` nor `components`, `content` imports only `content` and `zod`, `design-system` imports only `@/lib/class-names/cn`, `@/lib/class-names/join-class-names` and itself. Test files are excluded.
- A Biome plugin (`scripts/boundaries/biome-plugin.mjs`) reports an import that breaks the layout of ADR 0001 and 0002 as an error, in the editor, on commit and in `pnpm check`.

The repository map is in [README.md](./README.md) and the verified directory tree in `ARCHITECTURE.md` section 4.

## Dependency graph (module-level)

The rendering chain:

```mermaid
flowchart LR
    home["SiteHome (RSC)"] --> site["SiteShell (RSC)"] --> app["AppShell.client"]
    app --> main["PageMain (RSC)"] --> sections["Feature sections (RSC)"]
    app --> footer["Footer (RSC)"]
    sections --> content["content/*"]
    sections --> ds["design-system/*"]
    sections -.->|hosts| islands["client islands"]
```

- Most sections render inside the `components/Module` RSC wrapper.
- The main client islands are `InteractiveShell`, `CityCanvasLazy`, `ContactForm`, `ContactTimezone` and the `DawMixer*` controls, beside the shell chrome, the hero animations, `GlobalMotion` and the footer counters (the full list is in `ARCHITECTURE.md` section 3).
- Motion state lives on the DOM; the animated islands read it through `lib/motion/motion.ts`.
- `InteractiveShell` and `GlobalMotion` read the breakpoint through `useBreakpoint`, a `matchMedia` subscription with no context.
- `pnpm validate-content` imports every content module, so each module-level Zod parse runs. `content/_validate-client-content.ts` parses the content that client islands import without Zod.

The API paths, one flow per diagram.

Ask: the shell island and MCP agents reach the same in-process pipeline.

```mermaid
flowchart LR
    shell["InteractiveShell"] -->|HTTP| ask["app/api/ask"]
    mcp["app/api/mcp"] --> tools["lib/agent/mcp-tools"]
    mcp -->|passes askOnce| once["features/ask/server/ask-once"]
    tools -->|calls| once
    ask --> start["features/ask/server/stream startAsk"]
    once --> start
    start --> pre["features/ask/server/preflight"] --> rl["lib/rate-limit"]
    start --> gw["AI Gateway"]
    rl --> redis[("Upstash")]
```

Contact: the route saves, sends and queues on failure; the cron retries the queue.

```mermaid
flowchart LR
    form["ContactForm"] -->|HTTP| contact["app/api/contact"] --> submit["features/contact/server/submit"]
    cronretry["app/api/contact-retry"] --> retry["features/contact/server/retry"]
    submit --> outbox["features/contact/server/outbox"] --> redis[("Upstash")]
    retry --> outbox
    submit --> delivery["features/contact/server/delivery"]
    retry --> delivery
    delivery --> mail["lib/mail sendMail"] --> resend["Resend"]
```

Every scheduled route and the on-demand `measured-revalidate` use the same auth check.
After retrying messages and recording the run, `contact-retry` checks the city snapshot if time permits.
The check reads Redis directly and uses the same mail sender as the PageSpeed alert and the error digest.

```mermaid
flowchart LR
    cronretry["app/api/contact-retry"] --> auth["lib/server/cron-auth requireCron"]
    psi["app/api/psi-refresh"] --> auth
    digest["app/api/error-digest"] --> auth
    measured["app/api/measured-revalidate"] --> auth
    cronretry --> freshness["city-freshness · reportStaleCity"]
    freshness --> redis[("Upstash · city:snapshot")]
    freshness -->|stale or invalid snapshot| mail
    psi --> mail["lib/mail sendMail"] --> resend["Resend"]
    digest --> mail
```

The main dependency direction is `app → {features, components} → {content, design-system}` and `app/api → {features/*/server, lib}`.

The contact flow, its retry and its failure modes are in `ARCHITECTURE.md` section 7.

## Build system

- **Bundler:** Turbopack (Next 16). MDX compiled via `@next/mdx`, with local remark wrapper paths and the `rehype-pretty-code` package configured as string-tuples.
- **Type check:** `pnpm typecheck` runs `tsc` from TypeScript 7. The gates that parse source use the compiler API of `@typescript/typescript6`.
- **Install-time patch:** `patches/next@<version>.patch` (registered under `patchedDependencies` in `pnpm-workspace.yaml`) replaces Next's two legacy polyfill bundles with a one-line comment on every install.
  The `browserslist` floor (Chrome 93, Safari 15.4) never needs them.
  The same patch gives the browser build a small client router: the `browser` field of Next's `package.json` points ten router modules at `dist/client/lean/`, and the server build keeps the originals.
  Links between pages load documents. When a section is on the current page, `jump` can scroll to it and update the address with `history.replaceState`.
  The browser router supports hydration, address changes and Back and Forward within a page. [ADR 0031](adr/0031-browser-router.md) records the trade-offs.
  A router navigation loads the document, a router refresh does nothing, an edit under `pnpm dev` reloads the page, and a server action throws. Biome refuses `next/link`, `next/form`, `next/router` and every name of `next/navigation` except `usePathname`, `notFound` and `unstable_rethrow`.
  `lib/errors/retry-failed-page.ts` owns the retry of the error screens: a server error loads the address again, and a browser error renders again in place and loads the address when the same failure comes back, as it does after a cut connection.
  `scripts/__tests__/next-polyfill-patch.test.ts` and `scripts/__tests__/next-client-router.test.ts` fail when the patch no longer matches the installed Next.
  `prepare` installs the Husky hooks and skips CI and Vercel.
- **Install-time patch for field metrics:** `patches/web-vitals@<version>.patch` changes `dist/web-vitals.attribution.js`, the build behind the `web-vitals/attribution` import the app uses.
  `onLCP` reads the paint entries still queued on its observer before it disconnects, and `onINP` processes the entries waiting for idle before it reports a hidden page.
  `features/measured/ui/collect.client.early-finalize.dom.test.ts` and `collect.client.hidden-inp.dom.test.ts` fail when an install drops either behaviour.
- **Browser `process`:** `next.config.ts` points `next/dist/build/polyfills/process` at `lib/dom/process-shim.cjs`, an empty `env` in CommonJS so that `import` and `require` read it alike, so no client chunk carries the Node `process` polyfill. React and Next call `process.emit` only where `window.ErrorEvent` is missing, which no supported browser lacks. `__tests__/next-config-flags.test.ts` fails if a Next release moves that path, and `scripts/gates/check-process-shim.ts` fails a build where a client module reads anything else from the shim.
- **Rendering:** `cacheComponents: true` enables PPR / dynamicIO. `trailingSlash: false` is explicit.
- **Scripts (`tsx`-run):** content validation, static gates, PR checks, the AI eval harness, and the design-system changelog generator. See doc 07.
- **CSS:** Tailwind v4 via the single `@tailwindcss/postcss` plugin; no Style Dictionary, no CSS modules. Tokens are `@theme` custom properties (doc 04).

## Key files

| File                                      | Why it matters                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `app/_composition/SiteHome.tsx`                 | The composition root; shows the RSC/PPR posture for the whole site                                                           |
| `app/_composition/RootShell.tsx`                | Fonts, JSON-LD, the pre-paint motion bootstrap, analytics gating, shared by `app/(en)/layout.tsx` and `app/(pt)/layout.tsx`  |
| `next.config.ts`                          | The static security headers (CSP and reporting included), PPR, MDX                                                           |
| `lib/server/route.ts`                     | The `defineHandler` envelope - the API contract                                                                              |
| `lib/rate-limit/rate-limit.ts`                       | The table of limiters (limit, window, prefix per name) and its named getters; imports nothing from `features/ask`                |
| `lib/redis/redis.ts`                            | `getRedis`, `hasRedisCredentials`, the credential name pairs and `RedisNotConfiguredError`                                   |
| `features/ask/server/budget.ts`                       | The monthly and daily spend budget and the reservation record that settle or abandon it                                      |
| `features/ask/server/dedup.ts`                        | The identical-question lock: `checkIdenticalQuestion`, `releaseIdenticalQuestion`                                            |
| `features/ask/server/system-prompt.ts`                | How the AI persona imports shared content                                                                                    |
| `content/schemas.ts`                      | Defines the section schemas; a per-domain `*.schema.ts` file is imported from that file                     |
| `content/site-locale.ts`                  | Locale codes, `<html lang>` values, localized paths and the hreflang alternates every page and the sitemap derive from       |
| `content/section-registry.ts`             | The ten home navigation destinations in one keyed table (`SECTIONS`): ids, labels, icons and order derive from it           |
| `components/Module/Module.tsx` | RSC wrapper for terminal modules; Hero, About, Career and Footer render separately                                           |

## Routing tree

Three views make up the routing tree.

The shared shell renders both root layouts; the English group carries the home, reading, links and error routes:

```mermaid
flowchart TD
    shell["app/_composition/RootShell.tsx (RSC)<br/>fonts · JSON-LD · motion bootstrap · analytics"]
    layout["app/(en)/layout.tsx · html lang en-US"]
    layoutPt["app/(pt)/layout.tsx · html lang pt-BR"]
    shell --> layout
    shell --> layoutPt
    layout --> home["/ -> app/_composition/SiteHome.tsx (RSC, SSG+PPR)"]
    layoutPt --> homePt["/pt -> app/_composition/SiteHome.tsx (RSC, SSG+PPR)"]
    layout --> cv["/cv -> app/(en)/cv/page.tsx"]
    layout --> summary["/summary -> app/(en)/summary/page.tsx"]
    layout --> privacy["/privacy -> app/(en)/privacy/page.tsx"]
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
    layoutPt --> ptReading["/pt/cv · /pt/summary · /pt/privacy -> app/(pt)/pt/"]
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
    api14["GET /api/city/[version]"]
    api13["GET /api/status (PSI freshness, job runs, contact give-ups)"]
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

The user-facing routes are `/`, `/summary`, `/cv`, `/privacy`, `/links`, `/links/en` and the pt-BR twins `/pt`, `/pt/cv`, `/pt/summary` and `/pt/privacy`, alongside the design-system pages listed in `ds-nav.ts`, metadata routes and the API cluster.
`app/sitemap.ts` lists every page with its language alternates and a `lastmod` read from the committed ledger `lib/discovery/sitemap-lastmod.json` (`pnpm generate:lastmod`); `robots.txt`, `llms.txt`, `.well-known/agent.json`, `.well-known/security.txt`, `og.png` and `og-pt.png` are static files in `public/`.
`app/shell-answers/[locale]/route.ts` prerenders one JSON file of terminal answers per language, which the page requests once it is idle, so a page carries only its own language and the client bundle carries neither.
Home sections use the client `ErrorBoundary` component; its default fallback is a bordered box that keeps the island's `minHeight` (`--eb-min-height`), and decorative islands (CRT overlay, Matrix rain) pass `fallback={null}` and render nothing.
The English and pt-BR routes live in two route groups, `app/(en)` and `app/(pt)`, each with its own root layout that sets `<html lang>` and renders `app/_composition/RootShell.tsx`.
A navigation between the groups, such as the language switch, is a full document load.
App Router failures also have `app/(en)/error.tsx`, `app/(pt)/error.tsx` and `app/global-error.tsx`; there is no `loading.tsx`/`template.tsx`.
Each group's `[...missing]/page.tsx` renders `features/errors/ui/ErrorPages/MissingRoute.tsx`, which calls `notFound()` inside a `Suspense` boundary whose fallback is the 404 page, so the first bytes carry the page, the group's `<html lang>` and status 404; a `notFound()` outside a boundary prerenders Next's empty error shell instead.

## Terminal sections and navigation

`content/section-registry.ts` defines ten navigation destinations: Home (`bio`), Interactive shell, About, Contact, Measured, Projects, GitHub, Career, Guitar and mixer, and Opinions.
It holds the ten in one keyed table and derives the ids, icons, screen reader labels and navigation order from it; a section's order is its position in the table.
`content/section-labels.ts` exposes those labels and adds the scroll region labels; each module header shows its section label as a visible name beside the icon.

The JSX order in `app/_composition/SiteHome.tsx` is Hero, Shell, About, Contact, Measured, Projects, GithubSection, GitLog, Guitar (the guitar rig with the DAW mixer below it) and HottestTakes (with Unknowns nested inside).
Footer follows `PageMain` as its sibling.
The page follows this order at every width. The registry lists the same sections in the same order.

About contains the Whoami, Now, Responsibilities, retry-code and Stack panels, in that order, so Contact follows the stack list.
Responsibilities and retry code are named keyboard scroll regions inside About.
Projects contains its receipts.
GitHub (`sec-github`) shows the pull request totals, monthly chart and interactive city.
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
   - `CityCanvasLazy` loads `CityCanvas` near the viewport and passes it the version rendered by the server;
   - Matrix Rain is a `React.lazy` chunk that mounts after hydration;
   - the footer islands mount directly.

Routes that must stay static: `/`, `/pt`, `/cv`, `/summary`, `/privacy`, `/links`, `/links/en`, `/pt/cv`, `/pt/summary`, `/pt/privacy` and the `/design-system` layout export `ensureStatic = 'navigation'`.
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
city refresh: github-city-refresh.yml -> Redis city:snapshot
home render: cityEditions -> SiteHome -> GithubSection (summary and version)
city view:   CityCanvasLazy -> CityCanvas -> GET /api/city/[version]
psi cron:    /api/psi-refresh stores scores -> revalidateTag(measured:psi-scores, 'max')
on demand:   POST /api/measured-revalidate?target=ask|psi|all -> revalidateTag per tag, no Redis (ask-eval.yml, measured-refresh.yml)
request:     static headers -> cached static document -> client hydrates islands
```

The content layer is build-time: static copy is already in the prerendered output.
Measured reads live data through `features/ask/server/metrics.ts` and `features/measured/server/lighthouse-scores.ts`.
PSI uses its Redis cache and may fetch PageSpeed Insights when the cache is missing.
Those reads run while the page renders, at build and at each revalidation, never per view.
`POST /api/measured-revalidate` (the `CRON_SECRET` bearer) marks the `measured:ask-eval` or `measured:psi-scores` tag stale on demand, so a finished eval shows without waiting for the daily revalidation; it reads and writes no Redis.
Projects does not read the user agent or wait on live data.

`features/home/github/server/city-source.ts` caches the editions in `cityEditions`.
The home pages take the first edition.
If the published snapshot is valid and ends on or after the last day in `public/city.json`, the page uses it and revalidates on demand after an hour.
Otherwise it serves the committed file and revalidates on demand after a minute.
`GithubSection` renders the summary in HTML and passes the version and the camera instructions in the page language to `CityCanvasLazy`.
The canvas requests that exact version so the picture matches the summary even after a refresh.
The route checks the cached editions, then retries with `latestEditions` on a miss.
It returns immutable JSON for a match and 404 for an unknown version.

## End-to-end data flow #2 - `/api/ask` (the streaming AI feature)

Transport is **plain `fetch` reading a raw `ReadableStream` of `text/plain`** - not SSE, and the AI SDK runs server-side only.

The sequence runs in four parts, with the same participants throughout.

First the preflight chain - everything that has to pass before the model is called:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask
    participant RL as Rate limit

    U->>R: POST /api/ask { question, conversationId }
    R->>R: ASK_ENABLED kill-switch (503 unless true or unset)
    R->>R: isForeignRequest: Sec-Fetch-Site not same-origin or none, or a foreign Origin (403)
    R->>R: clientRateLimitKey(req)  (salted hash of the IP bucket)
    R->>RL: getAskLimit().limit(ipHash)  (8/h and 20/UTC day, per-instance fallback on outage, 429 + Retry-After)
    R->>R: content type must be application/json (415)
    R->>R: readBoundedBody (8 KiB, 413 payload_too_large)
    R->>R: parse + validate (question, locale, conversationId - trim, model sees <=500 chars)
    R->>R: isInjectionAttempt reject (400)
```

Then the dedup check, the budget reservation and the sentinel:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask
    participant D as dedup
    participant B as budget
    participant H as History

    R->>H: readHistory(conversationId), in parallel, 500ms
    R->>D: checkIdenticalQuestion (60s dedup, 429)
    R->>B: reserveBudget(512), counting a full history window
    Note over R,B: 503 when a cap is spent or the store is down, and the dedup lock is released
    H-->>R: last 6 usable turns within 2,500 tokens, or none
    R->>R: screenHistory over the earlier turns and the new question<br/>(send, drop the history, or 400 refunded)
    R->>R: mint 128-bit sentinel, wrap every visitor message as data-only
```

Then the model call and the streaming loop, with the egress guard on every delta:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask
    participant G as Output guard
    participant AI as AI Gateway

    R->>AI: streamText(ASK_MODEL, cached system instructions, earlier turns, new question)
    loop each delta (raced vs 12s stall limit)
        AI-->>R: text chunk
        R->>G: Layer-1 egress scan (leak markers / 4000-char runaway)
        alt leak/runaway
            G-->>R: abort -> append STREAM_ERR_SENTINEL
        else clean
            R-->>U: enqueue chunk
        end
    end
    alt provider failure, watchdog, interrupted finish or 30s deadline
        R-->>U: append STREAM_ERR_SENTINEL with the interrupted message
    else finishReason content-filter (model refusal)
        R-->>U: append STREAM_ERR_SENTINEL with REFUSAL_PREFIX and the refused message
    else finishReason length (output cap)
        R-->>U: append the truncation notice
    end
```

And finally the client-side rendering and the server-side settlement:

```mermaid
sequenceDiagram
    participant U as InteractiveShell
    participant R as /api/ask
    participant KV as Upstash Redis

    U->>U: parseStreamChunk per chunk,<br/>the typed line reads it<br/>once per frame
    R->>KV: before close: a completed turn of a conversation is logged and joins ask:turns:{id}, lock released (750ms)
    R->>KV: after(): settleReservation refunds the unused part
    R->>KV: after(): Layer-2 audit, ask-log write unless written before close, ask:conv:{id} index, guard counters
    U->>U: publishTurn() writes into history the answer,<br/>or the line that says why it ended
```

**Client-side rendering.** The streamed text goes to a store outside React and is typed out letter by letter. `TypedAnswerLine` renders it at most once per animation frame (`requestAnimationFrame`), and the rest of the shell does not render again.
Each chunk is parsed once; the frame callback and the stop path reuse that result.
`useAskStream` holds the turn view, and a change of that view renders `InteractiveShell` again.
The Hero boot loop does the opposite and mutates `textContent` directly with no React state (see doc 04).

**How a question ends.** `useAskStream` ends each question once: a complete answer, an error frame, a refused or failed request, the idle timeout, a stop, or a defect in the page. Each ending aborts the request and writes one result.
A cut connection arrives as a read error, so the protocol has no end marker.
A shell that React hides aborts the request at once and writes the stopped result when it is shown again. An unmounted shell aborts and writes nothing.
A defect while the result is written replaces it with the defect line. A defect after that leaves the written result alone and is only reported.
A defect while React renders the shell is not one of these endings: the error boundary around the shell replaces the whole shell with its fallback and a reload button.
When the newest question limit ends, the shell says so once through its status region. A wait that ended while the shell was hidden is not announced.

**Server timeouts.** 30s whole-request `AbortSignal`, 12s stall limit, 1s usage-resolve.
A reader that cancels mid-answer (tab closed, navigation) aborts the upstream call and still runs settlement and the ask-log write from `after()`, with status `aborted`; before the first token the output share of the reservation is refunded.
The shell client gives up after 15s with no token (idle timer, re-armed on every chunk) and offers a retry.
The contact form and the shell's forget actions post through `lib/http/post-json.ts`, which aborts after 20s (body read included); the abort lands in the generic failed-send alert and the fields unlock.
If usage cannot be resolved, the spend budget keeps the reservation.
Two cases differ: an upstream failure with no output and no usage gives it all back, and an answer that ends before the first token keeps only the input share.
If Redis fails during the reservation, `/api/ask` returns 503 rather than answer without a spend cap.
The rate limiters and dedup fail open, except the contact and ask limiters: when the shared one throws or times out, each server instance enforces the same limit in memory. That bounds abuse during an outage and is not a global quota ([ADR 0025](./adr/0025-rate-limit-fallback.md)).

## End-to-end data flow #3 - `/api/contact` (the write path via `defineHandler`)

The sequence runs in three parts, with the same participants throughout.

First the intake: the cross-site check, the rate limit, the content type, the bounded body, the schema, the honeypot and the message id - all before any work is done:

```mermaid
sequenceDiagram
    participant F as ContactForm
    participant H as defineHandler

    F->>H: POST /api/contact { name, email, message, hp_check }
    H->>H: isForeignRequest (403 forbidden_origin)
    H->>H: clientRateLimitKey(req)<br/>never fails, an instance salt<br/>after 500 ms without the shared one
    H->>H: getContactLimit().limit(ipHash)  (3/10m and 10/24h, 1s each)<br/>BEFORE the body is read, per-instance fallback on outage
    H->>H: content type must be application/json (415)
    H->>H: readBoundedBody (16 KiB, 413 payload_too_large)<br/>400 invalid_body when the body is not in after 5s
    H->>H: JSON.parse (400 invalid_json)
    H->>H: ContactSchema.safeParse (400 validation_failed)
    H->>H: honeypot hp_check filled? (400 rejected)
    H->>H: contactMessageId(name, email, message)<br/>keyed digest, the same message gets the same id
```

Then the durability-first write and the delivery attempt:

```mermaid
sequenceDiagram
    participant F as ContactForm
    participant H as defineHandler
    participant KV as Upstash Redis
    participant RS as Resend

    H->>KV: write contact:msg:id (durability-first, 2s deadline)<br/>a second send of the same message overwrites the record
    alt no time left to send
        H->>H: queue the message (next diagram)
    else write not confirmed and 20 such sends spent in this instance
        H-->>F: 502 storage_unavailable
    else write confirmed, or one more such send allowed
        H->>RS: send with Idempotency-Key contact:id<br/>10s, or what the 18s budget leaves
        alt Resend accepts
            H->>KV: drop a pending entry and a give-up mark (1s, best effort)
            H-->>F: 200 { ok: true, requestId: id }
        else error, timeout or missing key
            H->>H: queue the message (next diagram)
        end
    end
```

And the other branch of the delivery attempt - the send did not succeed, so the message goes to the outbox, whether or not the write was confirmed:

```mermaid
sequenceDiagram
    participant F as ContactForm
    participant H as defineHandler
    participant KV as Upstash Redis

    Note over H,KV: all queue steps share a 3s deadline
    H->>KV: admit the id, scored by this arrival, failed sends = 0<br/>refused when the record is not stored
    opt that write threw
        H->>KV: renew the entry, only if it is already pending
    end
    alt admitted or renewed
        H-->>F: 202 { ok: false, requestId: id, error: { code: queued, message } }
        F->>F: show saved, send not confirmed + LinkedIn link
    else both writes threw, or the deadline passed
        H-->>F: 502
    else outbox full or id confirmed not pending
        H->>KV: discard the record unless pending or given up
        alt id now pending
            H-->>F: 202 queued
        else discarded or cleanup failed
            H-->>F: 502
        end
    end
    Note over F,H: the 502 is delivery_unavailable after a confirmed write,<br/>storage_unavailable otherwise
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
    route -->|api| handler["defineHandler or the route's own handler"]
    handler --> failopen["rate limits fail open, contact and ask keep a per-instance limit; ask budget reservation fails closed<br/>defineHandler responses carry X-Request-Id"]
```
