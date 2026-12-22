# Architecture Overview

> High-level architecture, repository structure, layers, and dependency graph. Read root `ARCHITECTURE.md` for the system design and trade-offs.

## Request model

A request hits Vercel's edge, receives the static security headers from `next.config.ts` (CSP and reporting included), and is served by Next.js, which renders React Server Components (RSC, components that run only on the server).
The page `/` is partially prerendered (PPR).
A static shell (the chrome and the Hero) is prerendered, and the ASK and PSI reads are `use cache` components, each in its own `<Suspense>` boundary, filled while the page prerenders.
The CDN serves one finished document.
Client islands hydrate for chrome, animation and interaction.

Section content comes from typed, build-validated `content/*.ts` modules.
A few `/api/*` handlers form a thin BFF (backend for frontend: one server layer that shapes calls to outside services for this site) over Upstash Redis, Resend, the Vercel AI Gateway and Google PageSpeed Insights (PSI).
Rate limiting and dedup fail open, except the contact and ask limits, which fall back to a per-instance in-memory limit when the shared limiter throws or times out ([ADR 0025](./adr/0025-rate-limit-fallback.md)).
Each instance counts alone, so this bounds abuse during an outage and is not a global quota.
The `/api/ask` budget reservation and contact storage fail closed.
Stored messages stay queued when delivery fails.

## Architectural layers

```mermaid
flowchart LR
    edge["Edge<br/>next.config.ts"] --> pres["Presentation<br/>features · components · design-system"]
    pres --> content["Content<br/>content/*.ts · Zod schemas"]
    pres -->|"/api/* fetch"| bff["BFF<br/>app/api · lib"]
    bff --> ext[("External services")]
```

| Layer | What lives there |
| --- | --- |
| Edge | `next.config.ts` sets every security header (CSP, reporting endpoints, COOP, HSTS and the rest) as a static header, plus PPR and MDX. |
| Presentation | `app/_composition/SiteHome.tsx` is the composition root. `features/home/**/ui` holds the RSC sections; `app/_composition/ShellSection` and `app/_composition/AiMetricsSection` compose features, so they live beside `SiteHome.tsx`; client islands live in `client/` directories and `.client.ts(x)` files; `design-system/**` holds reusable primitives. |
| Content | `content/*.ts` typed modules, the Zod registry `content/schemas.ts`, and the build-time parse site `content/_validate-client-content.ts`. |
| BFF | `app/api/**` route handlers, the `defineHandler` envelope in `lib/server/route.ts`, and the server core in `lib/` (rate limit, Redis, env, ask, contact, mail). Server sections also read `lib` directly for measured data. |
| External services | Upstash Redis, Vercel AI Gateway, Resend, Google PageSpeed Insights, the YouTube Data API (through `features/links/server/feed.ts`) and Langfuse when its flag is on. |

**Layer ownership boundaries (who may import whom):**
- `content/*` holds typed data, schemas and shared presentation metadata. Server sections and client islands import different modules to control browser dependencies.
- `design-system/*` primitives use React and shared class utilities. Components import them through the public barrel or an internal module such as `Field`.
- `lib/**` is the server/BFF core. `lib/**/*.client.tsx` and a few browser utilities are the exception (client-side), clearly suffixed.
- `app/api/*` handlers depend on `lib`. The MCP adapter in `lib/agent/mcp-tools.ts` imports only `lib`: `app/api/mcp/route.ts` passes it `askOnce` (`features/ask/server/ask-once.ts`), `ask_erik` calls it, and it drives the shared `startAsk` (`features/ask/server/stream.ts`) in process.
- Biome `noRestrictedImports` overrides enforce the direction: `lib` imports neither `app` nor `components`, `content` imports only `content` and `zod`, `design-system` imports only `@/lib/class-names/cn`, `@/lib/class-names/join-class-names` and itself. Test files are excluded.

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
- The main client islands are `InteractiveShell`, `ContactForm`, `ContactTimezone` and the `DawMixer*` controls, beside the shell chrome, the hero animations, `GlobalMotion` and the footer counters (the full list is in `ARCHITECTURE.md` section 3).
- Motion state lives on the DOM; the animated islands read it through `lib/motion/motion.ts`.
- `InteractiveShell` and `GlobalMotion` read the breakpoint through `useBreakpoint`, a `matchMedia` subscription with no context.
- `content/_validate-client-content.ts` imports and parses every content module against the Zod schemas re-exported by `content/schemas.ts` and `contact.ts` at build time.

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

Cron: every scheduled route, and the on-demand `measured-revalidate`, passes one auth check; the PageSpeed alert and the error digest use the same mail sender.

```mermaid
flowchart LR
    cronretry["app/api/contact-retry"] --> auth["lib/server/cron-auth requireCron"]
    psi["app/api/psi-refresh"] --> auth
    digest["app/api/error-digest"] --> auth
    measured["app/api/measured-revalidate"] --> auth
    psi --> mail["lib/mail sendMail"] --> resend["Resend"]
    digest --> mail
```

The main dependency direction is `app → {features, components} → {content, design-system}` and `app/api → lib`.

The contact flow, its retry and its failure modes are in `ARCHITECTURE.md` section 7.

## Build system

- **Bundler:** Turbopack (Next 16). MDX compiled via `@next/mdx`, with local remark wrapper paths and the `rehype-pretty-code` package configured as string-tuples.
- **Type check:** `pnpm typecheck` runs `tsgo` (the native TypeScript compiler preview); `typescript` itself stays on 6.x for the mutation runner.
- **Install-time patch:** `patches/next@<version>.patch` (registered in `package.json` `pnpm.patchedDependencies`) replaces Next's two legacy polyfill bundles with a one-line comment on every install.
  The `browserslist` floor (Chrome 93, Safari 15.4) never needs them.
  `scripts/__tests__/next-polyfill-patch.test.ts` fails when the patch no longer matches the installed Next.
  `prepare` installs the Husky hooks and skips CI and Vercel.
- **Rendering:** `cacheComponents: true` enables PPR / dynamicIO. `trailingSlash: false` is explicit.
- **Scripts (`tsx`-run):** content validation, static gates, PR checks, the AI eval harness, and the design-system changelog generator. See doc 07.
- **CSS:** Tailwind v4 via the single `@tailwindcss/postcss` plugin; no Style Dictionary, no CSS modules. Tokens are `@theme` custom properties (doc 04).

## Key files

| File                                      | Why it matters                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `app/_composition/SiteHome.tsx`                 | The composition root; shows the RSC/PPR posture for the whole site                                                           |
| `app/_composition/RootShell.tsx`                | Fonts, JSON-LD, the pre-paint motion bootstrap, Vercel RUM gating, shared by `app/(en)/layout.tsx` and `app/(pt)/layout.tsx` |
| `next.config.ts`                          | The static security headers (CSP and reporting included), PPR, MDX                                                           |
| `lib/server/route.ts`                     | The `defineHandler` envelope - the API contract                                                                              |
| `lib/rate-limit/rate-limit.ts`                       | The table of limiters (limit, window, prefix per name) and fifteen named getters; imports nothing from `features/ask`                |
| `lib/redis/redis.ts`                            | `getRedis`, `hasRedisCredentials`, the credential name pairs and `RedisNotConfiguredError`                                   |
| `features/ask/server/budget.ts`                       | The monthly and daily spend budget and the reservation record that settle or abandon it                                      |
| `features/ask/server/dedup.ts`                        | The identical-question lock: `checkIdenticalQuestion`, `releaseIdenticalQuestion`                                            |
| `features/ask/server/system-prompt.ts`                | How the AI persona imports shared content                                                                                    |
| `content/schemas.ts`                      | Barrel over the per-domain `*.schema.ts` files and `schema-primitives.ts`; consumers import from it                          |
| `content/site-locale.ts`                  | Locale codes, `<html lang>` values, localized paths and the hreflang alternates every page and the sitemap derive from       |
| `content/section-registry.ts`             | The nine home navigation destinations in one keyed table (`SECTIONS`): ids, labels, icons and order derive from it           |
| `components/Module/Module.tsx` | RSC wrapper for terminal modules; Hero, About, Career and Footer render separately                                           |
