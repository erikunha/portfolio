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
Missing Redis credentials let requests pass the rate limit check.
If a configured Redis limiter throws or times out, contact and ask enforce limits in memory on each instance ([ADR 0025](./adr/0025-rate-limit-fallback.md)).
Other rate limits and dedup fail open.
The `/api/ask` budget reservation fails closed.
If the save is unconfirmed, each instance can still attempt up to 20 contact sends in 24 hours.
The contact route returns 202 when the send is unconfirmed and the queue confirms a pending entry.
A full queue can lead to 502.

## Architectural layers

![The edge sets headers. Page components read typed content and reach server services through the API.](./figures/system.svg)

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

![SiteHome passes PageMain and Footer through SiteShell to AppShell. Sections host the interactive islands.](./figures/home.svg)

- Most sections render inside the `components/Module` RSC wrapper.
- The main client islands are `InteractiveShell`, `CityCanvasLazy`, `ContactForm`, `ContactTimezone` and the `DawMixer*` controls, beside the shell chrome, the hero animations, `GlobalMotion` and the footer counters (the full list is in `ARCHITECTURE.md` section 3).
- Motion state lives on the DOM; the animated islands read it through `lib/motion/motion.ts`.
- `InteractiveShell` and `GlobalMotion` read the breakpoint through `useBreakpoint`, a `matchMedia` subscription with no context.
- `pnpm validate-content` imports every content module, so each module-level Zod parse runs. `content/_validate-client-content.ts` parses the content that client islands import without Zod.

The API paths, one flow per diagram.

Ask: the shell island and MCP agents reach the same in-process pipeline.

![The shell and MCP tool share startAsk, which checks requests before calling the AI Gateway.](./figures/ask.svg)

Contact: the route saves, sends and queues on failure; the cron retries the queue.

![Submission and retries share a Redis outbox and send email through Resend.](./figures/contact.svg)

Every scheduled route and the on-demand `measured-revalidate` use the same auth check.
After retrying messages and recording the run, `contact-retry` checks the city snapshot if time permits.
The check reads Redis directly and uses the same mail sender as the PageSpeed alert and the error digest.

![Four routes require cron authorization. Three can send alerts, including a warning about stale city data.](./figures/cron.svg)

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

Both root layouts render the shared shell. The English group carries the home, reading, links and error routes.

![The English and Portuguese layouts share RootShell. Both home pages use SiteHome.](./figures/routes.svg)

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

![The design system index renders OnThisPage and an opinion drawn from the hottest takes.](./figures/design-system.svg)

The pt-BR group mirrors the English one.

![The Portuguese layout serves the home and reading pages under /pt, plus the links page at /links.](./figures/pt.svg)

API handlers in `app/api/**` sit outside both route groups.

![The API groups reads, writes and scheduled jobs by HTTP method, including the MCP handler and its body limit.](./figures/endpoints.svg)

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

![The server renders the page and the CDN serves it. The browser loads the terminal and contact form independently.](./figures/render.svg)

1. `next.config.ts` `headers()` puts the CSP, the report-only probe and `Reporting-Endpoints` on every response as static headers.
2. The prerendered shell holds the `AppShell` chrome, the Hero (outside Suspense) and the above-the-fold sections.
3. The rest of the home is prerendered too: the ask and PageSpeed reads are `use cache` components filled while the page renders, so the CDN serves one finished document and no part of it waits on a request-time read.
4. The browser hydrates the chrome and the client islands:
   - `OnDemandIsland` defers hydration of the server-rendered shell and contact form independently. See [client islands](../ARCHITECTURE.md#client-islands) for the triggers and replay rules.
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
request:     static headers -> cached static document -> client hydrates chrome and starts the island loaders
```

The content layer is build-time: static copy is already in the prerendered output.
Measured reads live data through `features/ask/server/metrics.ts` and `features/measured/server/lighthouse-scores.ts`.
PSI uses its Redis cache and may fetch PageSpeed Insights when the cache is missing.
Those reads run while the page renders, at build and at each revalidation, never per view.
`POST /api/measured-revalidate` (the `CRON_SECRET` bearer) marks the `measured:ask-eval` or `measured:psi-scores` tag stale on demand, so a finished eval shows without waiting for the daily revalidation; it reads and writes no Redis.
Projects does not read the user agent or wait on live data.

`features/home/github/server/city-source.ts` caches the editions in `cityEditions`.
The home pages take the first edition.
The page prefers a valid published snapshot that ends on or after the last day in `public/city.json`. It revalidates a published snapshot on demand after an hour.
If the two editions differ only because the published copy lacks the added line count, the page uses the complete file and keeps both versions available.
Whenever it serves the committed file, it revalidates on demand after a minute.
`GithubSection` renders the summary in HTML and passes the version and the camera instructions in the page language to `CityCanvasLazy`.
The canvas requests that exact version so the picture matches the summary even after a refresh.
The route checks the cached editions, then retries with `latestEditions` on a miss.
It returns immutable JSON for a match and 404 for an unknown version.

## End-to-end data flow #2 - `/api/ask` (the streaming AI feature)

Transport is **plain `fetch` reading a raw `ReadableStream` of `text/plain`** - not SSE, and the AI SDK runs server-side only.

The route checks the request, reserves the budget, streams the answer and settles the charge.

First the preflight chain - everything that has to pass before the model is called:

![The ask route checks availability, origin, rate limits and the request body before starting a model call.](./figures/ask-entry.svg)

Then the dedup check, the budget reservation and the sentinel:

![History loads alongside duplicate and budget checks. Screening can keep history, drop it or reject the question.](./figures/ask-budget.svg)

Then the model call and the streaming loop, with the egress guard on every delta:

![The guard checks each chunk before release. A refusal, interruption or length limit changes how the stream ends.](./figures/ask-stream.svg)

And finally the client-side rendering and the server-side settlement:

![The shell renders once per frame at most. The server waits up to 750 ms for a turn write before closing.](./figures/ask-close.svg)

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
Closing the tab or navigating away during an answer aborts the upstream call. The server still settles usage and logs the `aborted` status in `after()`.
The shell client gives up after 15s with no token (idle timer, re-armed on every chunk) and offers a retry.
The contact form and the shell's forget actions post through `lib/http/post-json.ts`, which aborts after 20s (body read included); the abort lands in the generic failed-send alert and the fields unlock.
When the provider reports usage, the server charges that amount.
If the provider fails before any output and its usage promise rejects, the server refunds the full reservation.
Without reported usage, other upstream failures and guard aborts cost the full reservation.
For a server stop or an empty answer, the charge covers reserved input and estimated output, capped at the output limit.
Other answers with unknown usage keep the full reservation.
If Redis fails during the reservation, `/api/ask` returns 503 rather than answer without a spend cap.
Without Redis credentials, the rate limit check passes.
When the configured Redis limiter throws or times out, each instance enforces its own ask and contact limits in memory ([ADR 0025](./adr/0025-rate-limit-fallback.md)).

## End-to-end data flow #3 - `/api/contact` (the write path via `defineHandler`)

The contact route checks the request before it tries to save and send the message.

The handler checks the origin and rate limit before reading the body. It validates the message and checks the honeypot before assigning an ID.

![The salt and rate limit checks can use Redis before a honeypot rejection stops the handler from saving or sending the message.](./figures/contact-entry.svg)

The route tries to save the message first. If the save is unconfirmed, a local allowance can still permit a send.

![Resend acceptance returns 200. If a send needs an allowance and none remains, the route returns 502.](./figures/contact-send.svg)

If the send is unconfirmed or time runs out before it starts, the route tries to queue the message even after an unconfirmed save.

![The route returns 202 for a confirmed pending entry. A full queue can return 502. The initial save determines the error code.](./figures/contact-queue.svg)

The ordering is a security property.
Refuse cross-site requests first.
Hash the IP so no limiter key holds the raw address.
Rate limit and bound the body before reading it.
Validate before the work.
The salt lookup and rate limiter can already have used Redis when the honeypot rejects a request.
That rejection skips saving and sending the message.
Every response carries `X-Request-Id`.
See doc 05 for the full `defineHandler` contract and the other routes.

`/api/contact-retry` runs at 04:00 and 16:00 UTC (`0 4 * * *` and `0 16 * * *`). [`ARCHITECTURE.md`](../ARCHITECTURE.md) describes its checks and limits. The success response is `{ ok: true, requestId, data: { sent, failed, expired, exhausted } }`, with a matching `X-Request-Id` header.

## Request lifecycle summary (every request)

![The edge sets static headers for pages and APIs. Missing Redis credentials let requests pass the rate limit check. Ask and contact use per-instance limits if configured Redis fails.](./figures/edge.svg)
