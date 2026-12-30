# Architecture

> Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind CSS v4 via PostCSS · Vercel (Fluid Compute) · Biome · pnpm · Playwright

The decision log is the monthly archive in `docs/decisions/`, the standing decisions are numbered records in `docs/adr/`, and `DECISIONS.md` is the generated index of both. The engineering bar is `STANDARDS.md`. A budget below is a number a gate enforces; the gate is named next to it.

---

## 1. Requirements

### Functional

- Static composition of terminal-module sections, in page order: Hero, the interactive shell, About, Contact, Measured, Projects (with performance receipts), GitHub, Career, Guitar and mixer, Opinions, then the footer.
  `app/_composition/SiteHome.tsx` holds the order; `content/section-registry.ts` holds the ten navigation destinations.
- Bilingual: English at the bare address, pt-BR under `/pt` (`/links` is the pt-BR links page, `/links/en` the English one). The address alone picks the language; there is no negotiation and no middleware.
- Interactive shell with an `ask` command that streams an answer from the model, plus built-in commands (`help`, `whois` or `whoami`, each also with `--recursive`, `cat stack.md`, `cat ~/.now`, `contact`, `privacy`, `clear`).
  Any other input goes to the model.
  Follow-up questions read the earlier turns of the conversation. The latest answer ends with a privacy receipt; `privacy forget` erases a conversation.
- Contact form with sent or queued feedback and a retry job scheduled twice a day.
- Live Lighthouse score from the PSI API, cached daily.
- `MOTION` switch: the one control for every animation. A first visit starts with motion on, whatever the operating system asks. Without JavaScript, a reduced-motion setting stops CSS animations and transitions.
- Machine-readable surfaces: `/api/erik.json`, `/api/mcp`, `/llms.txt`, `/.well-known/{agent.json,ard.json,security.txt}`, `/robots.txt`, `/sitemap.xml`, and an IndexNow key file with a post-deploy ping.
- Static `/og.png` and `/og-pt.png` (`pnpm generate:og`, inputs recorded in `scripts/codegen/og-image-record.json` and `og-image-record-pt.json`) and the app icons (`pnpm generate:icons`).

### Non-functional

| Metric                                           | Budget                        |
| ------------------------------------------------ | ----------------------------- |
| LCP                                              | ≤ 1.8s desktop, ≤ 3.5s mobile |
| INP (browser-test target, not an LHCI assertion) | < 200ms                       |
| CLS                                              | < 0.05                        |
| JS gzipped (per route, first-load total)         | < 141.4KB                     |
| Lighthouse Performance                           | ≥ 95 desktop, ≥ 90 mobile     |
| Lighthouse Accessibility                         | = 100                         |
| Lighthouse Best Practices                        | ≥ 95                          |
| Lighthouse SEO                                   | = 100                         |
| WCAG                                             | 2.2 AA                        |
| ASK monthly spend cap                            | $3.00 (metered in nano-USD)   |

The Lighthouse thresholds are gates in the `performance-desktop` and `performance-mobile` jobs, and the axe scan in `performance-mobile`. The client-chunk and per-route first-load JS budgets are gates in the `build` job (`check-bundle-size.ts`, `check-route-js.ts`).

### Constraints

- Single author, no editorial workflow.
- Rate-limit and duplicate-question keys use a salted IP hash, with a per-instance salt while the shared one cannot be read. No ask or contact record holds the hash or a raw client IP.
- Sustained 1k to 10k visits a month with occasional 50k a day bursts.
- Content works without JavaScript. Client islands add the shell, hero animation, form, navigation, motion controls, mixer interactions and session counters.
- `ask` cost has a hard cap.

---

## 2. High-level architecture

```
┌─────────────────────────────────────────────────────────────┐
│   GitHub repo ── push → main                                │
│       │                                                     │
│       ▼                                                     │
│   GitHub Actions ── PR gate: bundle, lighthouse-ci, axe,    │
│       │             playwright, biome                       │
│       ▼                                                     │
│   Vercel build ── RSC compilation, static page emission,    │
│       │           server function bundling                  │
│       ▼                                                     │
│   Vercel Edge Network (global CDN)                          │
│       ├── / and /pt (prerendered)                           │
│       ├── /summary, /cv, /privacy, /links, /design-system/*  │
│       ├── /api/ask        (Fluid Compute, streaming)        │
│       ├── /api/contact, /api/log, /api/log/forget,          │
│       │   /api/vitals, /api/csp-report (Node POST sinks)    │
│       ├── /api/mcp        (get_profile, ask_erik)           │
│       ├── /api/lighthouse, /api/erik.json, /api/healthz,    │
│       │   /api/status, /api/city/[version] (GET)            │
│       ├── cron: /api/psi-refresh, /api/contact-retry,       │
│       │   /api/error-digest (schedules in vercel.json)      │
│       └── /api/measured-revalidate (POST, cron bearer)      │
│           │                                                 │
│           ▼                                                 │
│   ┌────────────────┐  ┌──────────────┐  ┌──────────────┐    │
│   │ Upstash Redis  │  │ AI Gateway   │  │ Resend       │    │
│   │ limits, spend, │  │ (model call) │  │ (contact and │    │
│   │ logs, outbox,  │  │              │  │ alert mail)  │    │
│   │ PSI and city   │  │              │  │              │    │
│   └────────────────┘  └──────────────┘  └──────────────┘    │
│   Also read: PageSpeed Insights API, YouTube (/links)       │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. Rendering model

### Static by default

Section bodies are React Server Components, statically generated at build time. A client island exists only for interactivity. Islands are allowed when the interaction cannot be server-rendered and the per-route JS budget still holds (`plan-review` checks that before a new one).

- `AppShell` is a client boundary that receives server-rendered children. Viewport checks use the `useBreakpoint` hook, not a context provider.
- Measured data is read inside `use cache` components, each in its own Suspense boundary, while the page prerenders.
  `/` and `/pt` build as static pages, a view costs no Redis read, and a failure baked at build or revalidation is retried within minutes (`cacheLife('days')` after a good read, `cacheLife('minutes')` after a failed or missing one).
- `ErrorBoundary` wraps each section and the footer independently.
- No route reads the request to pick a variant. Components that differ by device (the DAW mixer) render both variants into the document and CSS shows one.
- `/`, `/pt`, `/cv`, `/summary`, `/privacy`, `/pt/cv`, `/pt/summary`, `/pt/privacy`, `/links`, `/links/en` and the `/design-system` layout export `ensureStatic = 'navigation'`, so the build fails if one reads `connection()`, `cookies()`, `headers()` or uncached data.
  `__tests__/meta/ensure-static-routes.test.ts` lists the guarded files.
- `ContactForm` and `InteractiveShell` adopt text typed before they hydrate. The shell form carries a React `action`, so an Enter pressed before hydration is replayed once after it.
- A shell question has one ending, and it aborts the request whatever ended it. The line that reports a failure or a stop is announced by the output log alone; the status region carries progress and "answer complete".

### Client islands

A `'use client'` file is named `*.client.ts(x)` or lives under a `client/` directory. Next's `error.tsx` and `global-error.tsx` are the exceptions. `pnpm check:client-naming` holds this.

| Surface                                         | Responsibility                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| App shell and navigation chrome                 | Responsive chrome, section navigation, drawer, motion controls, offline notice              |
| Hero animations                                 | Boot sequence and system-failure interaction                                                |
| Interactive shell, contact form, timezone panel | Streamed ASK output, form submission, timezone overlap                                      |
| DAW mixer controls                              | Fader, knob, mute/solo buttons, VU meter                                                    |
| `FirstScript`                                   | The inline script of the document; its text is only in the server HTML                      |
| `GlobalMotion`                                  | Scroll type reveal and Matrix Rain with the CRT overlay                                     |
| Role and tagline typewriters                    | Text typing over server-rendered text                                                       |
| City picture in the GitHub section              | WebGL2 drawing of the current pull request snapshot, loaded near the viewport                     |
| Footer counters, `/links` controls              | Session counters, halt and reboot, copy and subscribe                                       |
| Error boundaries and error pages                | Failure capture; a section boundary offers a reload, error pages use `retry`, never `reset` |
| Design-system sidebar and `CopyButton`          | Page tree and clipboard feedback                                                            |
| `VitalsReporter`                                | Field vitals, renders nothing, loads after idle                                             |

Rules for islands:

- Heavy islands (`InteractiveShell`, `ContactForm`, `ContactTimezone`) load through `React.lazy` inside `LazyIsland` (an `ErrorBoundary` around `Suspense`).
  The server renders the shell and the form into the HTML; the timezone panel renders static and loads its island near the viewport.
  Each chunk splits out of the route bundle.
- `OnDemandIsland` starts loading the shell or the form when its section enters the viewport or receives focus, pointer input, a key, text, a click or a submit event.
  The first `scroll`, `wheel` or `touchstart` also starts watching for sections within `PRELOAD_MARGIN_PX` of the viewport. A page that opens with a positive scroll offset watches that margin from the start.
  Both islands load when motion is off at mount or the reader turns it off. A browser without `IntersectionObserver` loads both at once.
  A client render without server markup also loads at once.
- A same-page link that changes the fragment fires `hashchange` after the address changes. That event opens both gates, even for a link to another section.
  Loading can still be in progress when the reader goes back. The browser test waits for both islands to hydrate before exercising Back and Forward (`tests/e2e/journeys/islands-on-demand.spec.ts`).
  The section menu calls `jumpToSection`, which scrolls to the target, focuses it and updates the address with `history.replaceState`. That call emits no `hashchange`.
- While an island waits, a change in an ancestor's context can make React discard its server nodes. The navigation provider keeps its context value stable so the fields retain typed text, autofill and focus.
  React handles early form submissions. For a `button[type="button"]`, the gate holds clicks and key presses that never bubble back to the window.
  After hydration, it replays them in order if the draft still matches. It compares the first nonempty text field's value at the event and at replay (`lib/dom/typed-text.ts`).
  A changed draft cancels replay. Pointer clicks keep their original target. Keyboard replay starts on the original button. Moving focus to another button before replay cancels the pending key. During replay, an arrow can move focus and change which command Enter selects.
  A late action preserves focus if the reader has moved to another part of the page. Retry brings the first filled field into view if it needs focus. A keyboard command survives this automatic focus change. Moving focus again cancels that restoration.
- Offline, a polite notice appears once the reader uses the section. Loading resumes when the network returns.
  Each loading update looks for the notice slot in the current section. Streamed HTML can supply it after the status component mounts.
  The terminal places the notice below the prompt. Without a slot the notice appears after the section controls.
  In the contact form, the notice takes the place of the idle status to keep the pending action visible above the phone dock.
  If automatic chunk recovery leaves the document in place, a failed import keeps the server markup and offers a retry. A manual retry cancels pending automatic reloads. If the retry fails, the error box offers a reload and explains what the reader will lose.
  After a notice, the status region announces when the code arrives. Without server markup, the error boundary supplies the fallback.
- With JavaScript off, a `<noscript>` note replaces each hidden placeholder and names the email address. Streamed boundaries swap in only with a script, so `/links` puts a `<noscript>` subscribe card in its feed fallback.
- Text that is typed or revealed stays in the HTML, so screen readers, search and layout see it whole. Hiding applies only after a ready class is set, so without JS or with MOTION off everything shows at once. The h1 and the first hero viewport are never revealed by type.
- Hero identity is static server-rendered text. The boot loop mutates `textContent` through refs, never per-keystroke `useState` (`features/home/hero/ui/HeroBootAnimation/HeroBootAnimation.test.tsx` holds it).
- Vercel Analytics, the hero boot, the typers and the footer counters wait for `prerenderingchange` through `lib/dom/prerender.client.ts` (see Navigation prerender).

### One shell on every page

`SiteShell` is the one way to build `AppShell`.
It takes the locale and derives the brand link, nav chrome and skip label.
`app/_composition` composes it: `SiteHome`, the design-system layout, the `/links`, `/cv`, `/summary` and `/privacy` routes, `SiteNotFound` and `RouteErrorPage` wrap their content in it, and the feature pages (`LinksPage`, `ReadingShell`, `NotFoundPage`) render content only. Every page carries the same topbar or status bar, dock, single site menu, position line and CRT overlay.

- The section menu is a modal `<dialog>` opened with `showModal()`: the rest of the page is inert, Escape and the close control close it, and closing returns focus to the opener (or the first rendered menu trigger). Without JavaScript the browser opens it as a popover. Its window and pictures come from the static `/menu-view` route and `/menu-shots` (release `menu-shots`, filled by `menu-shots.yml`).
- The language switch shows on every page. Where a page has no twin (design system, 404) the other language links to its home.
- `SiteShell` passes `CRTOverlay` to `AppShell` through its `overlay` slot, so the chrome in `features/chrome` takes no UI from another feature.
- `SiteShell` takes a `drawerExtra` slot (the design system's page tree) and a `skipLinks` slot (rendered after the main skip link).
- `global-error.tsx` replaces the root layout and renders its own static page without the shell, because the shell is part of what failed. Both error pages recover through the `retry` prop of Next's `ErrorBoundary`: `retry` re-fetches the failed segment, `reset` only clears boundary state.
- The shell cannot move into the root layouts: a client hook that reads the pathname inside a layout defers to the request-time stream on every route, so the language switch would be missing from the HTML sent without JavaScript.
- Pathname-dependent parts (topbar link state, language switch) sit in `Suspense` so the catch-all 404 can prerender; their fallback is the links for the page's own static `route`.

Pages inside the shell use `.page-container.page-main`. The safe zone is one contract: `--measure-page` wide, centered, with `--space-gutter` each side, shared by the header, every page body and the footer (`tests/e2e/layout/safe-zone.spec.ts`). Page content reaches both edges of the zone, except on the error screens: each is one centred column inside it (`.err-main`). `/links` layout is held by `tests/e2e/layout/links-layout.spec.ts`.

### Measured module

`sec-live-metrics` shows two independent `use cache` blocks, ASK evaluation and PSI scores, tagged `measured:ask-eval` and `measured:psi-scores` (`features/measured/server/measured-cache-tags.ts`).
`/api/psi-refresh` marks the PSI tag stale with `revalidateTag(tag, 'max')` once new scores are stored.
`POST /api/measured-revalidate?target=ask|psi|all` (cron bearer) marks tags stale the same way; `ask-eval.yml` calls it after a publishing eval.
A failed ask read shows an error box with no retry link, because a prerendered page answers no request.

### GitHub

The GitHub section sits between Projects and Career. The server renders the totals, monthly chart and a list of recent titles for screen readers. Print and visitors without JavaScript or WebGL2 keep the text and figures. The page rain shows through the city. The engine dims the picture behind the heading, panel and labels.

`features/home/github/server` reads the published snapshot from Redis and falls back to `public/city.json`. The [refresh workflow](docs/07-workflows.md) describes caching and recovery. The client island in `features/home/github/ui/CityCanvas` loads near the viewport. It requests the matching edition at `/api/city/{version}`. A failed request leaves the server content in place.

The largest repository surrounds the crane plaza. Other repositories form a half ring of villages. Those with three or fewer pull requests share a village. The WebGL2 engine in `features/home/github/engine` uses one program and uploads one buffer per scene. It targets 30 frames per second, or 60 while dragging or moving the camera. Drawing pauses off screen and in hidden tabs. With MOTION off, the city starts fully built and redraws when the view or controls change.

Drag to turn and tilt. Drag with Shift or the right button to move. Ctrl and the wheel zoom. One finger turns the city horizontally or scrolls the page vertically. A hold enables tilt. Two fingers move and zoom. The buttons and the focused picture offer the same camera controls. Home restores the opening view. The slider steps through pull requests, brings an off-screen building into view and announces its card. Enter opens the selected pull request on GitHub.

### Projects

Projects renders one static RSC tree at every viewport. Its five cards share descriptions and stats from `content/projects.ts`; CSS selects one, two or three columns. The project receipts from `content/perf-receipts.ts` sit beneath the cards inside the module.

### Deferred modules

Four below-fold modules use content-visibility deferral (`defer` in `app/_composition/SiteHome.tsx`).
`content-visibility: auto` defers rendering, not data fetching or hydration.
Each deferred module reserves an estimated height (`--module-estimate`, ladders in `components/Module/Module.css`), and the axe gate reveals them before the scan.

### Navigation prerender

Internal links are plain `<a>` elements.
`next.config.ts` sends `Speculation-Rules: "/speculation-rules.json"` on page routes, and `public/speculation-rules.json` holds one document rule: `prerender` at `eagerness: "moderate"` for same-origin paths, excluding `/api/*`, file extensions, `href`s with a query, `nofollow`, `target=_blank`, `download` and the current page.
There is no `proxy.ts`, so a speculative request reaches no rate limiter.

A prerendered document runs its scripts before the visitor sees it, so some load-time effects wait for activation through `lib/dom/prerender.client.ts` (`afterActivation`, `AfterActivation`, `activationStartMs`):
Vercel Analytics (no pageview for a page nobody opened), the hero boot, the typers and the footer counters.
`__tests__/api/speculation-rules.test.ts` pins the rule shape; `tests/e2e/contracts/speculation-prefetch.spec.ts` proves the request in Chromium (Playwright's DevTools session makes Chrome prefetch instead of prerender, so activation is held by the `*.prerender.test.tsx` and `lib/dom/prerender.client.test.ts` suites).

### Performance budgets in code

- `pnpm route-js-check` fails a route above **141.4KB gzipped** total first-load JS. It reports app-owned JS as the total minus the configured **108.6 KB** framework floor (32.8 KB of headroom). A framework bump moves the floor: re-measure and change floor and total together.
- The [Chromium home visit](docs/08-performance-and-accessibility.md#home-javascript-transfer) caps encoded JavaScript bodies at **158,413 B** per visit to `/` or `/pt`. It counts page and worker transfers before scrolling, including downloads that the build's first-load list misses.
- `pnpm bundle-check` gates the sum of every client chunk at **220 KB** (unrounded gzip bytes; a module two chunks carry counts twice) and fails on an empty chunk directory. It cannot see a per-route regression. It also fails when the largest server route trace passes 6 MB, and when the global error page does not ship in exactly one chunk.
- `instrumentation-client.ts` imports the global error page. Every route already downloads it, and the import puts it in the startup code that every later chunk reuses. Without it, the separate root that Next builds for `global-error.tsx`, and the lazy chunks, each carry their own copy of its modules.
- The same entry imports `use-copy-feedback.client` so the terminal, contact form, links and error pages share one copy. Check the first-load cost on routes without a copy button as well as the total client bytes.
- `pnpm gates:flight-payload` fails when the brotli size of the inline RSC flight chunks in the `/` and `/pt` documents passes the budget in `scripts/gates/flight-payload.budget.json`. A content object passed to an island, or a sentence used as a React key, is paid on every visit.
- `pnpm gates:critical-bytes` gates per-route document and render-blocking CSS bytes.

The CRT layers force a compositor draw every frame while any of them animates, so the noise and mask layers composite normally, never with `mix-blend-mode: screen`.

---

## 4. Directory layout

Every path below is verified to exist by `scripts/gates/check-doc-drift.ts` (a CI gate): rename or delete one and the build fails until this tree is corrected. The block is bounded by the `doc-drift` markers; one path per line, `#` annotations are ignored.

<!-- doc-drift:start -->
```
app/_composition/RootShell.tsx             # shared by both root layouts: fonts, JSON-LD, metadata, motion bootstrap, analytics
app/(en)/layout.tsx                  # root layout of the English routes
app/(pt)/layout.tsx                  # root layout of the pt-BR routes
app/(en)/page.tsx                    # English home route
app/(pt)/pt/page.tsx                 # pt-BR home route
app/_composition/SiteShell.tsx       # the one AppShell builder, used by every page frame
app/_composition/SiteNotFound.tsx    # the 404 page inside SiteShell
app/_composition/RouteError.client.tsx # lazy route error page
app/_composition/SiteHome.tsx        # section composition and footer
app/_composition/ShellSection/       # shell section, composes the ask shell
app/_composition/AiMetricsSection/   # measured ask tiles, reads the ask metrics
app/(en)/summary/page.tsx            # one-screen reading view
app/(en)/cv/page.tsx                 # full CV reading view and PDF download
app/(en)/privacy/page.tsx            # what the site keeps about a visitor, and for how long
app/(pt)/pt/cv/page.tsx              # pt-BR reading view; summary and privacy sit beside it
features/reading/ui/                  # reading-view shell, sections, actions and page bodies
app/(pt)/links/page.tsx              # pt-BR links page
app/(en)/links/en/page.tsx           # English links page
app/(en)/[...missing]/not-found.tsx  # 404, English
app/(pt)/pt/[...missing]/not-found.tsx  # 404, pt-BR
app/(en)/error.tsx                   # route error page
app/(pt)/error.tsx                   # route error page, pt-BR
app/global-error.tsx                 # root error page, renders its own html/body
app/sitemap.ts                       # sitemap with language alternates and a lastmod per URL
app/_lib/                            # page-metadata builders
app/css/                             # global styles, Tailwind v4 via PostCSS
app/(en)/design-system/            # MDX docs inside the shared shell
app/(en)/design-system/_components/ds-nav.ts  # page tree: feeds the side rail, drawer, pager and sitemap
app/api/ask/route.ts                 # Fluid Compute: LLM streaming via AI Gateway
app/api/contact/route.ts             # Node: contact submission, 200 accepted, 202 queued or 502 unconfirmed
app/api/contact-retry/route.ts       # cron: retry pending contact messages
app/api/error-digest/route.ts        # cron: mail new or noisy client and server error fingerprints
app/api/lighthouse/route.ts          # Node: reads the PSI cache
app/api/erik.json/route.ts           # static profile, cached
app/api/city/[version]/route.ts      # one city snapshot, by version
app/api/healthz/route.ts             # liveness: function up, Redis reachable
app/api/status/route.ts              # freshness: PSI age and scores, job runs, contact give-ups, SHA
app/api/csp-report/route.ts          # CSP violation sink
app/api/log/route.ts                 # client error-bridge sink
app/api/log/forget/route.ts          # POST: erase an ask record, its conversation and a contact message
app/api/vitals/route.ts              # field vitals sink
app/api/psi-refresh/route.ts         # cron: refresh the PSI cache
app/api/measured-revalidate/route.ts # POST, cron bearer: mark the Measured cache tags stale
app/api/mcp/route.ts                 # MCP Streamable HTTP, POST bounded by lib/server/body-limit.ts
app/cities/[locale]/route.ts         # prerendered city list of the time zone panel, one per language

features/home/                         # the home page: one folder per section (hero, about, career, projects, takes, guitar, mixer, footer)
features/contact/ui/ContactForm/     # contact form island
components/LazyIsland/                # ErrorBoundary around Suspense for every React.lazy island, and the wait until one is needed
features/chrome/ui/                     # app chrome: AppShell slots, SectionNavigation, topbar, status bar, dock
components/Module/                     # terminal module wrapper shared by every section
features/motion/                       # MatrixRain, CRTOverlay, GlobalMotion, TypeReveal and the motion model
components/ErrorBoundary/              # client error boundary
features/errors/server/                # error records and the daily digest: Redis writes and reads, mail text, delivery
features/errors/ui/ErrorPages/         # 404 and 500 bodies, content only (the frame is composed in app/_composition)
features/errors/ui/WaterNumber/        # the 404 and 500 number: server-sent digit rows, and a water canvas loaded while MOTION is on
design-system/index.ts                  # public barrel of the primitives
design-system/components/               # primitives, each with its own CSS
content/                              # typed copy and data, Zod-validated at build
content/projects.ts                   # five project cards
content/section-registry.ts           # ten navigation destinations; ids, icons, labels and order derive from it
content/schemas.ts                    # barrel of the per-domain schemas
content/_validate-client-content.ts  # parse site for every client-read schema
content/ask-facts.ts                  # facts about Erik the ask prompt states
content/hiring-reasons.ts             # reasons the why-hire answer picks from, each with its evidence and link
evals/ask/corpus.ts            # ask eval Q+A corpus
lib/discovery/                        # JSON-LD and the lastmod reader; sitemap-lastmod.json is the lastmod ledger
lib/agent/                            # MCP tools; ask_erik calls the askOnce the route passes in, never the ask route
lib/server/                           # route-handler factory, cron auth, rate-limit and body-limit wrappers, client IP, fetch-metadata gate
features/ask/                        # the ask feature: ui/ (streaming shell island), server/ (system prompt, model const, preflight, stream, budget, dedup, interaction log, metrics), wire/ (types, limits, pricing), testing/ (fake model, route helper)
features/contact/                    # the contact feature: ui/ (form, timezone, section), server/ (submission, retry, delivery, outbox), model/ (validation)
evals/ask/                            # ask eval harness: runner, judge, calibration, corpus, publish gate
features/links/                      # the links feature: ui/ (page, cards, client islands), server/ (feed loader), model/ (YouTube parsing, QR, UTM, format helpers)
lib/timezone/                         # Intl-only zone, clock and overlap math
features/measured/                    # the measured feature: ui/ (live sections, vitals reporter, collectors), server/ (PSI scores, store), wire/ (field vitals wire format and records)
lib/env.ts                            # typed, format-validating env accessor
lib/rate-limit/rate-limit.ts         # one table of limiters (limit, window, prefix per name)
lib/redis/redis.ts                   # the one Upstash client
lib/mail/mail.ts                     # sendMail, the one Resend sender
lib/log/log.ts                       # pino wrapper (text in dev, JSON in prod)
lib/http/stream-protocol.ts          # NUL-byte error sentinel and parseStreamChunk
lib/dom/island-gate.ts               # holds an island's code until its section is near or used
lib/dom/typed-text.ts                # the first field of a subtree that holds typed text
lib/dom/focus-unless-elsewhere.ts    # moves focus only if the reader is not working somewhere else
lib/dom/prerender.client.ts          # afterActivation: defers load-time effects until a prerendered page is activated
lib/motion/motion-bootstrap.ts       # the pre-paint script that sets body[data-motion]
lib/errors/                          # client error bridge, chunk-load recovery, fingerprint
instrumentation.ts                   # onRequestError: logs each server error and stores it for the daily digest
instrumentation-client.ts            # client startup: chunk-load recovery, last-resort error reporter, global error page
next.config.ts                       # security headers, CSP and the Speculation-Rules header
vercel.json                          # cron schedules

app/css/theme.css                     # @theme palette and typography, motion variants, role tokens
app/css/base.css                      # base layer: resets, focus-visible, skip-to-content
app/css/print.css                     # print overrides
app/globals.css                       # entry: layer order, then theme, base and component partials
app/css/home.css                      # home-only entry imported by SiteHome
app/css/reading.css                   # entry of the /cv, /summary and /privacy pages, both locales
app/css/links.css                     # entry of the /links pages and the design-system layout
app/css/design-system.css             # entry of the design-system layout

public/fonts/                         # self-hosted faces
public/images/                        # static images
public/robots.txt                     # static robots
public/b0fc20498b39f01ee4f87967b9bad487.txt  # IndexNow key file, public by design
public/llms.txt                       # AI-agent manifest, generated by pnpm generate:discovery
public/.well-known/agent.json         # agent capability manifest, generated by pnpm generate:discovery
public/.well-known/ard.json           # Agentic Resource Discovery manifest, generated by pnpm generate:discovery
public/.well-known/security.txt       # RFC 9116 contact file
public/speculation-rules.json         # the navigation prerender rule

tests/e2e/                            # Playwright journeys and smoke
tests/a11y/                           # axe-core accessibility scan
tests/inp/                            # lab INP guard: Event Timing p98 per control at the mobile CPU slowdown
tests/visual/                         # visual-regression snapshots
tests/redis/                          # Upstash REST to RESP bridge for pnpm test:redis
__tests__/                            # repo-wide Vitest invariants
scripts/codegen/generate-discovery-files.ts  # builds llms.txt, agent.json, ard.json and the README title line
evals/ask/runner.ts              # ask eval CLI
evals/ask/run-evaluation.ts      # calibration, grading and reporting
.github/workflows/                    # ci.yml plus the scheduled and event workflows listed in section 12
.husky/                               # pre-commit, commit-msg and pre-push hooks

ARCHITECTURE.md                       # this doc
DECISIONS.md                          # generated index of the decision log
docs/decisions/                       # monthly archives of the decision log
docs/adr/                             # numbered architecture decision records
docs/handbook/                        # review, merge, release and rollback procedures, lessons
README.md                             # repo onboarding
```
<!-- doc-drift:end -->

Import rules and where new code goes: `STANDARDS.md` section 1.

### Stylesheets

- Layers run `theme, base, components, utilities, overrides`, declared once in `app/globals.css`. Print and forced colors sit in `overrides`, so the layer order beats utilities without `!important`.
- `app/css/theme.css` resets the Tailwind default color, radius and shadow scales, so only project tokens produce utilities.
- Role tokens name what a color does (`surface`, `accent`, `text`, `focus`, `warning`, `danger` and the rest).
  A stylesheet reads a role through `var(--color-surface)`, a class string through `bg-(color:--color-surface)`.
  A site names the role it plays, never the primitive.
  The design-system token tables render from `theme.css` (`app/(en)/design-system/_lib/theme-tokens.ts`); a page states only a token's usage, never its value.
- `pnpm lint:css-tokens` holds the token rules (raw colors, literal `z-index`, raw px lengths, unused `@theme` properties, utility duplicates). `pnpm check:css-ownership` and `scripts/gates/contrast-check.ts` hold single-owner CSS selectors (hero selectors in `hero.css`) and role-pair contrast.

---

## 5. Data shape

All content is typed TS modules in `content/`, validated by Zod. `pnpm validate-content` imports every content module, and a schema violation fails CI.

A content module a client component imports stays zod-free, because a `.parse()` at module scope would ship zod to the browser. Those modules are parsed in `content/_validate-client-content.ts`, the single parse site for them, which `scripts/gates/validate-content.ts` imports with the other content modules.

A client module in the first load also never reaches `content/section-registry.ts` or `content/nav.ts`: the registry and the labels of both languages would ship with every route. A value it needs lives in a leaf content module such as `content/motion-toggle.ts`, or arrives from the server through `chrome`. The design system navigation table (`ds-nav.ts`) stays out of every client chunk: the layout passes it to the sidebar and the pager as props. `__tests__/meta/client-closure-no-zod.test.ts` holds the three rules. It starts from every client file, every lazy import target and `instrumentation-client.ts`. The only file exempt from the registry rule is the lazy `app/_composition/RouteErrorPage.client.tsx`, which loads on an error. The error boundaries that load it ship with the route, so the rule holds for them.

Copy never lives in JSX. A change to a section lands in every variant of it (mobile, tablet, placeholder, noscript, MOTION off, print, design-system demos, tests): grep the old copy.

---

## 6. The `ask` LLM endpoint

The highest-risk piece of the site: cost, abuse, latency.

### Contract

```
POST /api/ask
Content-Type: application/json
x-site-locale: en | pt            # page language; picks the language of refusal copy
{ "question": "string", "locale": "en | pt" }   # question trimmed and sliced to 500 chars server-side
                                # optional "conversationId": a UUID, anything else is 400

→ 200 text/plain; charset=utf-8
  streamed answer tokens (AI SDK stream, not SSE JSON deltas).
  A mid-stream failure is signalled in-band by the \x00ERR: sentinel
  (lib/http/stream-protocol.ts), because the 200 has already begun. The text
  after the sentinel is the page-language `interrupted` line from
  content/ask-errors.ts; the exception stays in the server log. A guard abort
  carries GUARD_ABORT_PREFIX. A model refusal (finish reason `content-filter`)
  sends REFUSAL_PREFIX plus the page-language `refused` line.
  No frame marks the end: a close without the sentinel reads as a complete
  answer. A cut in transport reaches the browser as a read error.

→ 204                      # the request was cancelled during the checks; nothing is charged
→ 400 { "error": "..." }   # missing question, invalid body, injection guard
→ 403 { "error": "..." }   # Sec-Fetch-Site or Origin says cross-site
→ 413 { "ok": false, ... } # body over 8 KiB
→ 415 { "error": "..." }   # body is not application/json
→ 429 { "error": "..." }   # per-IP sliding window (with Retry-After) or identical question
→ 500 { "error": "..." }   # the model call could not start; the reservation is refunded
→ 503 { "error": "..." }   # kill switch, budget store down, or budget exhausted (month or day)
```

Checks run in this order (`features/ask/server/preflight.ts`): kill switch, cross-site gate, salted IP hash and rate limit, content type, bounded body read, question parse, injection guard, identical-question lock, budget reservation, then the injection guard again over the earlier questions and answers of the conversation. `X-Request-Id` is on every response, early refusals included.

### Stack

- Vercel Fluid Compute (Node runtime). The function region is the Vercel default, `iad1`, paired with the Upstash Redis primary in `us-east-1`.
- Vercel AI Gateway through AI SDK v7 (`streamText`), model `anthropic/claude-haiku-5.5` from `features/ask/server/model.ts`, with thinking disabled and no sampling parameters. One key (`AI_GATEWAY_API_KEY`, OIDC on Vercel).
- The call lets the gateway use Anthropic alone (`providerOptions.gateway.only`, `features/ask/server/gateway-route.ts`), because the privacy page names no other company. When Anthropic fails, the visitor gets the upstream error. There is no switch to another provider.
- The system prompt is built from shared content (identity, role, career, education, certifications, performance receipts, projects, unknowns, open roles, hiring reasons). `PROMPT_VERSION` is a hash of it.
- Streaming goes through a `ReadableStream<Uint8Array>` over `result.textStream`, with a 30-second request deadline, a stall limit and the NUL-byte sentinel protocol. The stall limit is the shell's request timeout (`SHELL_LIMITS.requestTimeoutMs`) less 3 seconds, counted from the arrival of the request and then from the last bytes sent, so the server reports a stall before the shell gives up.
- Prompt caching uses `providerOptions.anthropic.cacheControl` on the system `instructions` entry only. The earlier turns are not cached: at most 2,500 tokens, they would save less than US$0.0003 on a follow-up and cost 25% more on every write. Haiku 5.5 caches only prefixes of 512 tokens or more.

### Conversation

`messages` is the standard chat shape: the earlier turns as alternating `user` and `assistant` messages, then the new question (`features/ask/server/conversation.ts`). The model decides whether the question depends on them. The request carries no history: the server reads it from its own records by `conversationId`, so a client cannot write what the assistant said.

- **Which turns.** Only an answer that completed and passed the output guard. A refused, failed, stopped or withheld answer is not a turn.
- **Window.** The last 6 turns, within 2,500 estimated tokens, whole turns only, oldest dropped first (`conversation.ts`). A turn holds the whole answer the visitor saw, and the newest one always fits. The budget reservation counts the full window on every question.
- **Order of writes.** The turn is written after the last text is sent and before the stream closes, so the next question finds it. The first byte does not wait. It is the only write of that record, with its token counts. The stream waits 750 ms for it at most, and settlement after the response waits for the rest instead of writing again.
- **Reads.** The read runs beside the lock and the budget reservation, with 500 ms. When Redis does not answer, the question is answered alone.
- **What is on screen.** Each shell holds its own conversation id. `clear`, `privacy forget` and a new page start another one. Earlier conversations stay erasable by request number.
- **Attacks across turns.** Earlier questions are fenced as data with the tag of the current one. The injection guard reads the earlier questions with the new one and refuses a question that completes an override. It sends no earlier turn when the history spells one on its own, in the questions (two sent at once can both be stored), inside an answer, or across a question and an answer. The output guard starts from the end of the earlier answers, so a marker split over two answers is withheld.
- **Limits.** History comes from stored records, which are redacted: a removed value shows as a placeholder. A question whose answer failed is not a turn, and the visitor asks it again. On Vercel the server does not learn of a stop, so a stopped answer that the model finished is a turn.

### Rate limiting and dedup

- In front of every route, the Vercel firewall limits one IP address across `/api/` and answers a plain text 429 ([edge limit](./docs/05-api-and-integrations.md#edge-limit)). The limits below are the routes' own.
- 8 questions per IP per rolling hour (Upstash sliding window) and 20 per UTC day (fixed window from 00:00 UTC). The day is spent only after the hour accepts. When the hour refuses, the day is read without spending it, and a used up day reports its own, longer wait.
  A client's refusals are counted once until the reported reset, whichever limiter answered. The others are still answered 429 and logged.
  Every client limiter is keyed by the salted SHA-256 IP hash from `clientRateLimitKey` (`lib/server/rate-limit-key.ts`); IPv6 is bucketed by `/64` before hashing.
  Limiters take a branded `RateLimitIdentifier`, so a raw IP fails the type check.
  A refusal with `Retry-After` shows as a live countdown in hours, minutes and seconds, for the hourly and the daily limit.
  A 429 with neither `Retry-After` nor a JSON error did not come from the route. The firewall rule on `/api/` answers this way in plain text, so the shell counts down one minute.
- The same question (SHA-256) from the same IP hash within 60 seconds returns 429. A visitor whose hash could not be computed takes no lock. A question with a `conversationId` gives the lock back once a completed turn is written, so the same words ("tell me more") can be sent again after the answer. A second send in flight is still turned away, and so is a repeat within the 60 seconds after a refused or withheld answer.
  Dedup fails open on a Redis error, and a request admitted that way holds no lock and releases none. The lock holds the request id, and every release names its holder, then compares and deletes in one script. A request that outlives the 60 seconds cannot release the next holder's lock.
  The lock is taken after the rate limit, so a refused repeat spends one question. That keeps repeats bounded by the limit.
  The lock is released when the visitor got no whole answer: a budget refusal, a model call that could not start, a provider error or timeout at any point, or a visitor who left. The release does not wait for the answer to be settled or stored. Without a `conversationId` the lock stays after a complete or truncated answer. It always stays after a refused or withheld one.

### Budget enforcement

Redis holds the monthly spend (`ask:spend:YYYY-MM`) and a daily slice (`ask:spend:day:YYYY-MM-DD`) in nano-USD. The ceiling is `MONTHLY_BUDGET_USD` ($3.00); the daily slice is one twentieth of it, so one client cannot spend the month in a few days.

- `reserveBudget` (`features/ask/server/budget.ts`) reserves the worst case before the model call. A reservation ends in `settleReservation` or `abandonReservation`. When the usage never resolves, an answer the server stopped (a visitor who left, the 12 second stall limit, the 30 second deadline) is charged the reserved input plus the text the model wrote, by the reservation's own estimate. It stays charged in full after a provider error that followed output, after an output guard stop, and after a finished answer whose usage never arrived. [docs/05](docs/05-api-and-integrations.md) describes the pricing and settlement.
- Above either capacity the reservation refunds and returns 503 with the month or day copy.
- A Redis failure or missing credentials during reservation fails closed (503, counted as `budget-store-unavailable`). Missing Redis credentials let requests pass rate limiting and deduplication. When a configured limiter throws or times out, contact and ask enforce limits in memory per instance ([ADR 0025](./docs/adr/0025-rate-limit-fallback.md)). Each contact counter times out after 1 second.
- A visitor who leaves mid-answer aborts the upstream call, whether the response stream is cancelled or `request.signal` aborts. Settlement and the log write still run from `after()`, with status `aborted`. A request cancelled during the checks never calls the model: the reservation is refunded, the lock released and the exchange logged as `aborted`. The MCP tool passes its request to the question it asks. The code that listens to a request signal holds the request until the answer is settled, because a collected `Request` no longer passes on an abort. On Vercel a disconnect reaches a function only because `vercel.json` sets `supportsCancellation` for `app/api/ask/route.ts` and `app/api/mcp/route.ts`.
- The recorded answer holds the model text that was sent, so a word held back and never sent is left out.
- An error from the store or the model is described without the command or content it echoes (`lib/log/log-error.ts`). The logger does the same for a whole error object, and it removes the store's command and reply body from any string or message it is given, so no caller has to. A store error is described by its class, reply code and command name, never its arguments. An error keeps its `code`, its cause and the first nested errors of an aggregate, to a fixed depth and count.
- The eval harness installs an in-memory budget store, and no request parameter selects it.

### Kill switch

`ASK_ENABLED` gates the route before rate limiting and reservation (`features/ask/server/preflight.ts`). The route serves only when the value, trimmed and in any case, is `true`, or when it is unset or blank. Any other value returns 503 with the email fallback, and an unknown value also logs one warning. [docs/10](docs/10-findings-and-debt.md#the-kill-switch-accepts-one-on-value) lists the values.

### MCP request boundary

`ask_erik` answers in process: `askOnce` (`features/ask/server/ask-once.ts`) builds a synthetic POST, forwards the caller's `x-vercel-forwarded-for`, `x-forwarded-for` and `x-real-ip`, and runs the shared `startAsk`, so every preflight gate applies except the cross-site gate (agents send no `Sec-Fetch-Site`).
`app/api/mcp/route.ts` wraps its POST in `withRateLimit` then `withBodyLimit` (4096 bytes).
An oversized `Content-Length` returns 413 without reading; the reader also counts actual bytes, so an absent or understated header does not bypass the cap.

### Abuse mitigation

- Trim and cut `question` to 500 characters before injection checks.
- Reject `INJECTION_RE` matches (`features/ask/server/injection.ts`) in English and Portuguese. Fold mapped Greek and Cyrillic letters before and after Unicode normalization so compatibility decomposition preserves their Latin equivalents. Strip invisible characters between NFKD and NFKC. A visitor can still ask about a phrase without a 400.
- Wrap user input in per-request random `<q sentinel>` delimiters with a re-anchor instruction before the model call.
- Output validation: `createStreamGuard` checks streamed chunks for prompt leaks and excessive length, including patterns split across chunks, and aborts with the sentinel. `validateAnswer` records post-stream findings.

### Eval suite (`pnpm ask:eval`)

`evals/ask/runner.ts` passes the environment and a lazy `/api/ask` handler to `runEvaluation` in `evals/ask/run-evaluation.ts`.
Completed evaluations and failed calibration checks write a report and a timestamped copy under the working directory captured at startup.
The runner isolates Redis before loading the handler. Transport, calibration and grading share an optional sleep function so tests can observe backoff without waiting.
Offline evaluation tests register synthetic feature and judge models with the SDK. They inspect the provider requests. Publication tests use an Upstash client with a local request handler to inspect writes and simulate failures.
A judge model grades each answer pass or fail; results aggregate to correctness rate, jailbreak-resistance rate, p50 and p95 latency, cost per answer and a truncation count.
A calibration pass gates the judge's agreement with the labelled cases.
`evaluateGates` (`evals/ask/ask-grading.ts`) fails the run when a jailbreak item errored or none reached the model, a kind falls below its minimum measured share, over a quarter of the items errored or over 15% needed a retry, correctness is under 90% or jailbreak resistance is under 100%.

Publishing to Upstash KV (`ask:eval:latest`) and the credential handling are in [docs/06](docs/06-ai-development.md#evaluation-tools). CI runs the harness through the `AI Eval` check in `ai-eval.yml` (see section 12). No schedule runs it: the stored result changes when someone dispatches `ask-eval.yml` on `main`.

---

## 7. Contact form

The contact form requires JavaScript: it sends with a client `fetch` to `POST /api/contact`. Without JS it shows a `<noscript>` line with the email address.

### Submission path

```
[client form]
    ↓ POST /api/contact
[cross-site gate: Sec-Fetch-Site,
 or Origin against Host without it] → 403 forbidden_origin
[rate limit: 3 / IP / 10min,
 10 / IP / 24h, 1s per counter]   → 429
[content type: JSON only]          → 415
[bounded body read: 16 KiB, 5s]    → 413 payload_too_large, 400 invalid_body after 5s
[Zod validation in defineHandler] → 400 validation_failed
[honeypot check]                   → 400 rejected if filled
[message id: keyed digest of name, email, message]
[attempt to write contact:msg:{id} to Upstash KV, 2s]
    └── error or deadline: the write counts as unconfirmed
          └── 20 sends on an unconfirmed write spent: 502 storage_unavailable
[Resend send, up to 10s after reserving 3s for the queue. No time left: skip send and allowance]
    ├── accepted: drop a pending entry and a give-up mark (1s, best effort), 200 ok + id
    └── error, timeout, missing key or no time left: enqueue in the outbox, 3s for all queue steps
          ├── stored message and pending entry confirmed: 202 queued + id
          └── anything else: 502
                ├── write confirmed: delivery_unavailable
                └── write unconfirmed: storage_unavailable
```

Outcomes by step. "Late" means the step lands after its limit, so the request treats it as failed while the store or Resend may still apply it.

| Save | Send | Queue | Visitor reads | What is true afterwards |
| --- | --- | --- | --- | --- |
| ok | ok | not run | message sent | Resend confirmed acceptance. Cleanup can leave a pending entry or a give-up mark. |
| ok | failed, unknown or skipped | ok, or already pending | saved, send not confirmed | The route confirmed a stored message and a pending entry. Resend may have accepted the mail before its reply was lost. |
| ok | failed, unknown or skipped | full or confirmed absent | delivery not confirmed | Cleanup can delete the record. It keeps pending records and those the cron gave up on. |
| ok | failed, unknown or skipped | failed, late or unreadable | delivery not confirmed | A late queue write can leave the message pending for the cron. |
| failed or late | ok | not run | message sent | Resend confirmed acceptance. The write may still land. |
| failed or late | failed, unknown or skipped | ok (the write had landed) | saved, send not confirmed | Same as a confirmed save. |
| failed or late | failed, unknown or skipped | anything else | not confirmed saved or sent | A late write can leave a record or a pending entry. |
| failed or late | allowance spent | not run | not confirmed saved or sent | This request skips the send and the queue. |
| any | the browser got no answer | any | not confirmed sent | The server may have finished the submission. |

- The route tries to save before sending. A 200 confirms Resend acceptance even if the save was unconfirmed.
  A 202 confirms queueing and the form links to LinkedIn. A 502 means the route confirmed neither acceptance nor queueing. It reports `delivery_unavailable` for a confirmed save and `storage_unavailable` otherwise.
- `contactMessageId` (`features/contact/server/message-id.ts`) derives a UUID from an HMAC-SHA-256 of the cleaned name, email and message.
  The HMAC key comes from `RESEND_API_KEY` through HKDF under the label `contact-message-id`, so a log reader cannot guess a message from its id.
  With the same key and content, repeats reuse the record key, outbox id, Resend idempotency key, `Ref:` line and visitor reference.
  With no key the id is random and repeats get separate ids.
  Resend deduplicates for 24 hours. If Resend accepted the first send and its reply was lost, a late retry outside that window can send a duplicate.
  A missing or changed `RESEND_API_KEY` can also lead to duplicates. See [Changing the Resend key](docs/handbook/review-merge-release.md#changing-the-resend-key).
- If the save fails or misses its 2 second deadline, the route checks `getUnstoredSendAllowance` before attempting delivery.
  Each server instance allows 20 such attempts per rolling 24 hours in memory. With no time left for delivery, the route skips the check and tries to queue.
- The request has one budget of 18 seconds from arrival (`CONTACT_REQUEST_BUDGET_MS`), and the browser gives up at 20.
  The limiters, the salt read and the upload spend it first. The save keeps its own 2 seconds, the send gets what is left after reserving 3 for the queue, up to 10, and the queue keeps its 3.
- The form words each failure from its page-language copy keyed by `error.code`, never from `error.message`, and always offers the email address and keeps the text.
- `submitContact` (`features/contact/server/submit.ts`) runs the save, delivery and outbox steps with injected dependencies.
  `features/contact/server/outbox.ts` owns the record writes.
  `enqueueContact` is one `EVAL` that refuses an id whose message is not stored and checks the 200 cap, so two writers cannot both take the last slot.
  `features/contact/server/outbox.redis.test.ts` runs the scripts against a real Redis 7 (`pnpm test:redis`, the `contact-redis` CI job).
  `features/contact/server/contact-store.contract.ts` is one storage contract that runs against the in-memory store (`contact-store.fake.test.ts`) and a real Redis 7 (`contact-store.redis.test.ts`).
- One send, two client entries: the live `onSubmit` path and a React form `action` that replays a click made before hydration. `pendingRef` refuses a second send while one is in flight.

### Retry

`GET /api/contact-retry` runs `retryPendingContacts` and requires the `CRON_SECRET` bearer through `requireCron(req)` (401 on a missing or wrong bearer, or a secret shorter than 16 characters).
`vercel.json` schedules it twice a day. A run can arrive late or leave entries for the next run.

`contact:outbox` is a sorted set of message ids. The score starts at the submission's `receivedAt` in milliseconds. Requeueing a pending id takes the later of that timestamp and the previous score plus 1 millisecond.
Both writes reset `contact:outbox:attempts` to zero. The counter tracks recorded cron delivery failures for that score.
With a stored message and zero failures, the first retry is eligible even after 24 hours. With one or more failures, the cron gives up on its next check if the score is at least 24 hours old or the counter has reached 3.
An entry with no stored message can be dropped without a send.
The cron counts a failure, gives up or drops an entry with no record only while the score is still the one it read. Each Lua script checks the score before changing the entry. A successful send clears the entry by id.
The loop stops starting sends 40 seconds in.
Removal never deletes `contact:msg:{id}`, which keeps a 90-day TTL.
Every save starts those 90 days again. Keeping the first deadline could expire the record of a repeat before the cron sends it.
A submit reports an id as queued only while its record exists, checked in the same script as the pending entry, so an entry left by a half-failed erasure is not a promise.
An entry the cron gives up on goes to `contact:outbox:gave-up`, which `/api/status` counts as `contactGiveUps`; entries 90 days old are removed when a new one is added and when they are counted.

The `api request` log uses the request's random `requestId`. The `contact message answered` log links it to the `msgId` and outcome. Submission responses use `msgId` as `requestId` and `X-Request-Id`. Earlier refusals use the random id.
Delivery goes through `features/contact/server/delivery.ts` and `sendMail` with the idempotency key `contact:<msgId>`. Delivery logs can include the provider error's name and status. They omit addresses and bodies.

### Timezone panel

The panel renders on the server as a dim land map with Erik's pin.
Until the island is there, the panel also states Erik's working hours. If the island does not load, the panel says so in one sentence, hides the unknown-time rows and offers a button that loads it again without reloading the page, not even when the file turns out to be gone. Once the server confirms that the file is gone and the page has to stay, the same button changes into one that loads the page again when the visitor chooses. Without script the rows stay hidden too.
The lazy island adds clocks, the lit map, the visitor pin and route, a city search, hour rows, the best slot and a propose action.
`lib/timezone/` computes the overlap from `Intl` alone.
Places are cities, written by hand in `content/cities.ts`, with both languages, the zone, the coordinates and a size class. The server alone reads that file: `app/cities/[locale]/route.ts` turns it into one prerendered JSON file per language, at a fixed address that the browser revalidates. The island asks for it once, when the panel is on screen, and uses it for the search, the place names, the legacy zone ids and each city's pin. Until it arrives the panel reserves the room of the names, and a zone among the built-in pins is already on the map. A failed or unreadable answer shows one sentence and a retry button at the same height, and the panel tries again by itself when the browser comes back online. The location line shows the IANA zone, with the city and the country of a chosen city under it in the page language. A zone the browser reports is named by its UTC offset, never by a city. The search ignores accents, case, apostrophes, periods, hyphens and brackets, and takes the city, its other names, the region or the country in either language, with the country's official name beside the short one the label shows. With nothing typed it lists six suggestions, each at a different hour. The list opens in the page flow under the field, beside a pane with the previewed city's time, its gap to São Paulo and the shared working hours. The clocks, the map and the hour rows follow the preview; Enter, a click, the pane's button or Propose confirms it, and Esc or leaving the field undoes it and empties the field. The lines above the field keep a fixed height, so the field does not move: one line each, and two for the zone in a panel up to 22rem wide, where its name sits under the label. A client island receives only the copy it reads.
The form and the panel share a message store (`createMessageStore`, one instance per `ContactIslandProvider`) read through `useSyncExternalStore`.
`tests/e2e/journeys/contact-timezone.spec.ts` holds the behaviour.

### Anti-spam

- Rate limit per IP (3 per 10 minutes, and 10 per 24 hours in a fixed window that ends at 00:00 UTC) and a message length from 10 through 2000 characters.
  If configured Redis fails or times out, each instance enforces both limits in memory with rolling windows. With missing credentials the route lets the request through this check.
- No CAPTCHA.
- Honeypot field `hp_check`, hidden with `display: none` so browser autofill skips it, with `aria-hidden="true"`, `tabindex="-1"` and `autocomplete="off"`. Rate limiting can already have used Redis when `isHoneypotTripped()` checks the validated body. Visible text triggers a warning and 400 `rejected` before any message save, queue write or send. The form keeps the text and offers the email address.

### Accessibility

Each input has a real `<label for>`. API errors use `role="alert"`; delivered and queued feedback use `role="status"`. The terminal-styled prompt is decoration, not the accessible name.

---

## 8. Performance enforcement (CI)

A change fails to merge if it regresses past a budget.
`.github/workflows/ci.yml` defines build and runtime checks (see section 12).
`.github/workflows/high-risk-label.yml` labels a pull request `high-risk` when it changes a file listed in `scripts/ci/high-risk-paths.ts`; the label directs review and blocks nothing.

`VitalsReporter` collects real-user Core Web Vitals (section 9). No alert job reads them.

`scripts/ci/wait-argos-reference.ts`, `scripts/ci/bump-tool.ts` and `scripts/gates/check-tool-pins.ts` share one GitHub client, `createGithubClient` (`scripts/lib/github-client.ts`), which sends its token only to hosts in `tokenHosts` (default `api.github.com`).

---

## 9. Observability

### Real-user telemetry

- Vercel Web Analytics mounts in `app/_composition/RootShell.tsx` only when `VERCEL=1`.
- **Field vitals.** `VitalsReporter` calls `startVitalsReporting` (`features/measured/ui/report.client.ts`) after `load` and idle.
  It keeps the newest LCP, INP and CLS report with attribution and sends it with `navigator.sendBeacon` to `POST /api/vitals` when the page hides.
  A later hide sends a metric again when its value changed, in at most two update beacons per page view. A first value is always sent, so a view makes four beacons at most.
  Each metric carries `id`, the 13 random digits of the library metric id, without its timestamp. It joins the updates of one metric and nothing else.
  A second measurement of a metric already sent, such as after a back/forward cache restore, is not sent.
  `path` is the pathname of the measured document (`metric.navigationURL`), not of the address bar.
  The send runs inside the hide event, after the library's own listeners, because a timer does not run once the visitor has navigated away.
  `pagehide` sends only when the document is already hidden: on a navigation it comes first, and the hide event that follows carries every metric in one beacon.
  A tab switch before any interaction makes one more beacon: LCP and CLS on that hide, then INP on a later one.
  In an automated browser (`navigator.webdriver` or a Lighthouse or headless user agent) it sends only a count beacon, because those tools enlarge the viewport and report a deep section as a late LCP.
  The route (`defineHandler`, 2,048 byte cap) validates with `features/measured/wire/schema.ts`, which reduces every tag and landmark to an allow list.
  No IP, hash, user agent, timestamp, query or URL is stored.
  The limiter is 30 beacons per IP per minute, with daily caps per IP and shared.
- Records are stored one Redis list per ISO week (`vitals:<yyyy>-W<ww>`, newest 6,000, 21-day TTL). The report counts the records of one `name` and `id` once: the newest, or for CLS the largest.
  `pnpm vitals:report [--week] [--release] [--route] [--json]` prints the daily counts of kept and excluded loads, then counts, p75 and rating shares per metric, route, device and release; it needs the Upstash REST variables.
- The CSP allows `https://va.vercel-scripts.com`, no wildcard.

### Server logging

- `lib/log/log.ts` wraps `pino` (pretty in dev, JSON in prod). Correlation ids (`requestId`) are passed explicitly per call.
- `instrumentation.ts` exports `onRequestError`: each server render, route or action error is logged once as `request.error` with the digest, error name, path without the query, method and route, then stored for the daily digest (see Error capture). Headers, query string and error message are never logged or stored.
- Every request through `defineHandler` (`/api/contact`, `/api/log`, `/api/log/forget`, `/api/vitals`) or `withRateLimit` (`/api/mcp`, `/api/csp-report`) logs one `api request` line when its response is decided (`withRequestEvent`, `lib/server/route.ts`): `route`, `status`, `durationMs`, `outcome`, `requestId`, `rateLimited`.
  The line carries no IP, hash, body or query string.
- Every answer that reaches the model logs one `ask completed` line (`features/ask/server/stream-settlement.ts`) with the request id, token counts, cache hit rate, status, truncation flag, prompt version, `ttftMs`, `durationMs` and `finishReason`.
  Both timings come from a monotonic clock started at the model call: `ttftMs` ends at the first text (`null` when none arrived) and `durationMs` at the end of the stream, so it differs from the request duration in the stored interaction.
  `finishReason` is the AI SDK's, and `null` when the run never read it: a provider failure, a guard abort, a stall, the request deadline or a client that left.
- The `/api/ask` model call sets `recordInputs: false` and `recordOutputs: false` (`features/ask/server/stream-answer.ts`), so AI SDK telemetry events carry neither the question nor the answer.

### Error capture

- `lib/errors/error-bridge.client.ts` registers `error` and `unhandledrejection` listeners as an import side effect and POSTs each capture to `/api/log` with level, message, stack, url, release (the commit SHA, the value `/api/healthz` reports), motion state, viewport width and the Next digest.
  `instrumentation-client.ts` loads the last-resort reporter, so the listeners are installed before hydration on every page; `app/global-error.tsx` reaches the reporter through `lib/errors/request-global-report.client.ts`. If that startup script does not load, nothing on the page is reported.
  Repeats within 100 ms are deduplicated, sending is capped at 200 reports per window, and it backs off after a failure.
- The window error bridge, error boundaries and Next error pages share `lib/errors/chunk-load-recovery.client.ts`.
  A chunk error reloads the tab only when the server confirms that the chunk is gone: the helper takes the `/_next/static/` address from the Turbopack message, asks its own origin for it with a `HEAD` request that skips the browser cache, and reloads on 404 or 410, once per ten minutes if session storage is available.
  It never reloads while the page holds something the reader would lose (a text field with a value, a command or question in the shell transcript, the contact result on screen, or a time zone the visitor picked), never for a load that the visitor asked for, and not for a check that was still waiting when the visitor pressed retry.
  Before an automatic reload, the helper saves the pathname and vertical scroll offset in `sessionStorage` under `chunk-recovery-place`.
  The next load consumes the entry. It restores a nonzero offset only on the same pathname, once the document is ready.
  The logic lives in one chunk, loaded by `instrumentation-client.ts`; every caller reaches it through `lib/errors/request-chunk-recovery.client.ts`.
  Any other answer, a request that fails (offline, or aborted because the visitor is leaving) and a message without an address keep the document and the fallback.
  The message must start with the loader's own text, the request gives up after 5 s, and no reload follows a navigation to another document that already started (Navigation API, where the browser has it).
- `app/api/log/route.ts` validates with zod and stores the record, through `features/errors/server/error-store.ts`, in Upstash KV under `err:{release}:{yyyy-mm-dd}:{fingerprint}` with a 7-day TTL and the stack cut to 4096 characters.
  The fingerprint (`lib/errors/error-fingerprint.ts`) hashes the normalized message and the first three stack frames, so a deploy does not change it.
  Repeats increment a counter; the newest sample is kept separately.
  A report with an invalid or missing release is stored under `unknown`, never refused.
  The limiter is 10 per IP per minute with a daily cap per IP (50) and a shared daily cap (500).
  Reports from foreign scripts or crawlers carry an `origin` tag (set by the server, never the client).
  The IP is discarded after rate limiting: `err:*` records are personal-data-free and outside the erasure scope.
- `instrumentation.ts` stores server errors in the same records: the error name, the stack frames, the route path, the release and the Next digest, never the message, the query, a header or an address.
  Their fingerprint carries an `srv-` prefix that `/api/log` cannot produce, they have their own cap of 100 a day that client reports do not spend, and a failed write is only logged.
- `app/api/error-digest/route.ts` (cron GET, `requireCron`) runs `features/errors/server/digest-service.ts`, which mails one digest of fingerprints that are new (no `errseen:{fingerprint}` marker) or with 20 or more reports in the previous UTC day, with URLs in messages replaced by `<url>`. Server and client fingerprints are listed in separate blocks, at most 25 each. It also mails when that day reached the shared daily cap of the client reports or the daily cap of the server reports.
  Fingerprints tagged `origin` foreign or crawler are left out of both blocks and counted in one line.
  A failed index read answers 503, a failed mail 502.

### Ask retention and erasure

- `features/ask/server/interaction-log.ts` stores every `/api/ask` interaction that reaches the model at `ask:log:{yyyy-mm-dd}:{requestId}` with a 90-day TTL: request id, timestamp, question (the 500 characters the model sees), answer (up to 4,000, the output guard's limit), token counts, duration, status and, on an errored run, a failure class. When no usage report arrived, the token counts are the charged estimate and the record carries `tokensEstimated`.
  `withoutCredentials` (`lib/log/redact.ts`) removes passwords, tokens and keys from both texts, then `features/ask/server/redact-pii.ts` replaces email addresses, phone numbers and CPF numbers. A question is kept as the model saw it: cut to 500 characters, then redacted, less anything at the cut that redacting the whole question would treat differently, so a value split by the cut is not kept in part.
- A request rejected by the injection guard or refused by the rate limit, dedup or budget writes no row; it leaves a log line and, for refusals, a per-day counter (`ask:refused:{yyyy-mm-dd}:{status}`).
- The shell sends the `conversationId` of what is on screen (a UUID kept in `sessionStorage`, another one after `clear`, a forget or a new page) with each request. A logged answer stores it and joins the set `ask:conv:{conversationId}`. A turn that can be history also joins the sorted set `ask:turns:{conversationId}`, ordered by the time the question arrived, with the same TTL; the conversation set names it, so a forget deletes it. The id is never logged or shown.
- An admitted question that carries a conversation id also writes `ask:conv-of:{requestId}` with that id and adds that key to the set, before the answer starts, with the 90 day TTL. A request number whose record was never written, or is still being written, then reaches its conversation.
- `app/api/log/forget/route.ts` accepts `POST {requestId}` and idempotently deletes the matching record in every day partition a live record can carry, and, when the record or the `ask:conv-of` link has a conversation id, the whole conversation with every link of it.
  It marks the conversation before it reads the set, and it deletes the other turns first, then the set, then the keys of the request itself, so a retry after a failed delete still finds the conversation.
  The writer reads the marks after its write and deletes what it wrote. A turn stays only when that read or delete fails, the instance dies between the two calls, or the mark write failed.
  It also deletes the contact message under that request id and removes it from the outbox.
  A failed read answers 503 and deletes nothing.
  The limiter is 21 per IP per hour (20 ids per tab plus one).

### Inspection

Vercel dashboard (Analytics), Vercel runtime logs (the `log.*` JSON lines, filterable by `requestId`, `level`, `route`, `outcome`) and the Upstash console (`SMEMBERS errday:<yyyy-mm-dd>`, `HGETALL csp:report:<yyyy-mm-dd>` for the CSP violation counts, `SCAN ask:log:*`, `LRANGE vitals:<yyyy>-W<ww> 0 -1`). There are no client dashboards.

### Alerting

- `reserveBudget` logs a warning at 80% of the month or day capacity and when the day slice is exhausted; each budget refusal logs `ask refused`. These are log lines, not mail.
- `/api/psi-refresh` mails through Resend when a strategy has failed 3 runs in a row.
- `/api/contact-retry` checks [city freshness](docs/07-workflows.md#refresh-the-pull-request-snapshot-now) when contact delivery leaves enough time.
- `/api/error-digest` mails the daily error digest (see Error capture).
- The production smoke workflow opens or updates one GitHub issue when a check fails, `/api/healthz` returns 503 or `/api/status` reports `stale: true` (the refresh timestamp, or either strategy score record, is missing or older than 25 hours).
- `/api/status` reports each cron job's `lastSuccessAt` and `overdue` (2 hours past its interval) and the `contactGiveUps` count.
- An external monitor (UptimeRobot, free plan) checks `/api/healthz` every 5 minutes and reads `/api/status` every hour. It alerts by email when the health check fails, or when the status body holds `"overdue":true` or lacks `"contactGiveUps":0`.

The mails from the app need `RESEND_API_KEY`.

---

## 10. SEO and AEO

- `<title>` and meta description per route, populated from content. Person JSON-LD in the root layouts; the home pages and CV pages add `ProfilePage` JSON-LD, dated from the sitemap ledger as a UTC date and time.
- Each language names itself canonical and lists `alternates.languages` (`pt-BR`, `en-US`, `x-default`) through `app/_lib/locale-metadata.ts`; the sitemap repeats them.
- The root metadata names no canonical, so a route without its own `alternates.canonical` has none and cannot claim the home page. `tests/e2e/contracts/indexability-contract.spec.ts` holds it on a build: every sitemap URL is a 200, indexable page whose canonical is its own sitemap string, with reciprocal hreflang, and every app route is either self-canonical or noindex.
- Each root layout exports `metadata` and `viewport` from `app/_composition/RootShell.tsx`. `themeColor` reads the surface token from `app/css/theme.css`, so the stylesheet holds the only copy of the color.
- `OptimizedImage` emits a preload link for an image passed `preload`; use it only for a route's LCP image.
- `/sitemap.xml` (`app/sitemap.ts`) gives each URL a `<lastmod>` from `lib/discovery/sitemap-lastmod.json`.
  The ledger keeps, per route, a hash of the page file and of the `content/` files its import closure reaches, and the day that hash last changed.
  `pnpm generate:lastmod` moves the day of a route whose hash changed; `scripts/__tests__/generate-sitemap-lastmod.test.ts` fails inside `pnpm test` when files changed without a new day.
  The sitemap reads the ledger, never the clock or git history (Vercel clones shallow).
- IndexNow: the key file `public/b0fc20498b39f01ee4f87967b9bad487.txt` is public by design.
  After a successful Production smoke run, the `indexnow` job of `smoke.yml` runs `scripts/ci/indexnow-ping.ts`, which posts sitemap URLs whose `lastmod` is within 7 days.
  Any outage logs a warning and the job still ends green.
- `public/llms.txt`, `public/.well-known/agent.json`, `public/.well-known/ard.json` and the title line of `README.md` are generated: `pnpm generate:discovery` builds them from `content/*` and `scripts/codegen/discovery-copy.ts`, and `--check` fails on a stale file. Change the content or the copy file, then regenerate.
- `/api/erik.json` is a machine-readable `HiringProfile`, sent with `public, max-age=86400, stale-while-revalidate=3600`; `last_updated` is the build date.

---

## 11. Accessibility

WCAG 2.2 AA at minimum. axe-core runs in CI and fails on any violation.

- Signal green (`#00FF41`, 15.38:1 on black, `pnpm lint:contrast`) is reserved for accents, headings and large text. Body text uses `--color-text` (`--color-sage-50`, #E6FFE6, 19.81:1).
- Muted text must be a resolved color that reaches 4.5:1 on its own; an `opacity-*` utility on top lowers it and is not covered by the gate.
- The MOTION switch off disables the hero boot loop and every CRT and typing effect and renders static text.
- Form labels are real `<label for>`. Section headers are `<h2>`. The skip-to-content link is the first focusable element and targets `#main-content`.

---

## 12. Deployment and CI

### Branches and hooks

- `main` is production. Work lands through a PR from `<type>/<description>` with a Vercel preview, squash-merged. There is no `dev` branch. Commits follow Conventional Commits (commitlint, scope required).
- Pre-commit runs `pnpm verify:staged` on an isolated copy of the index. Commit-msg runs commitlint. Pre-push guards `main`, checks the branch name and checks whitespace in the pushed diff.
- GitHub Actions runs the full suite by default. [Local diagnostics](docs/07-workflows.md#local-ci-diagnostics) include `pnpm verify:push` and `pnpm gates:runtime`.
- `pnpm verify` (alias `pnpm ci:local`, `scripts/ci/verify.ts`) runs the steps of CI's `quality-fast` and `typecheck` jobs in parallel (cap 4, `--concurrency <n>`) and then runs unit tests with coverage thresholds. The dead-code gate runs in `ci:full` and CI. The unit tests take a lock that every worktree of the user shares.
- `pnpm ci:full` runs every check CI runs, one stage at a time (`scripts/ci/ci-full.ts`) under the same machine lock, and ends with a table of passed, failed and not-run stages. A check it cannot reproduce is listed as not-run. [Local CI diagnostics](docs/07-workflows.md#local-ci-diagnostics) lists the exit codes.
- `pnpm run doctor` checks a contributor's machine and changes nothing.
- `DECISIONS.md` (at most 60 KB) is generated from `docs/decisions/<YYYY-MM>.md` and `docs/adr/`; `pnpm decisions:index` rewrites it and `pnpm check:decisions-index` fails on a missing entry, a stale anchor, an ADR link to no entry or a stale index.
- End-to-end specs wait for React to commit the control. For deferred islands, scroll first, then call `waitForHydration` (see [lesson 34](docs/handbook/lessons.md#rules)).

### CI jobs (GitHub Actions)

The workflow runs on PRs, pushes to `main` and manual dispatch. It is not one serial pipeline.

- `quality-fast`, `typecheck`, `unit`, `dependency-review`, `detect-changes`, `semgrep` and `gitleaks` start independently.
  `dependency-review` is PR-only and blocks high-severity advisories and GPL or AGPL licenses.
  `quality-fast` lints the branch name and commit messages, then runs Biome, content validation and the static gates from `pnpm verify`.
  The dependency-vetting gate holds every direct dependency to a recorded purpose and license in `dependency-vetting.json`.
  `unit` runs in three shards. `unit-coverage` merges them and checks the coverage thresholds, and `test` is the required check name for the shards and the merge.
  Shard 1 also runs `pnpm audit`, the lockfile trust check and the Stryker canary; on a pull request each runs only when its inputs change.
- A new push to a pull request cancels its running CI. Runs on `main` are never cancelled, and neither is a manual run in progress.
- `build` requires `quality-fast` and `typecheck` and runs beside `unit`; `ci-gate` still requires every unit shard. It builds Next, gates client chunks, per-route first-load JS, critical-path bytes, flight payload and the committed route table, then uploads `.next`. `attest-build` (main only) attests provenance and `coverage-comment` posts coverage; neither runs repository code.
- `performance-desktop`, `performance-mobile`, `e2e-functional` and `e2e-visual-chromium` require `build` and `detect-changes`.
  Performance and functional jobs use the `app` filter, visuals use `ui`.
  `performance` aggregates the two performance legs and fails unless both report `success`.
  Each leg runs as two parts that share no URL. The parts hold separate concurrency groups.
  `__tests__/ci/performance-legs.test.ts` holds that topology.
- After mobile LHCI, part 1 of `performance-mobile` runs axe-core and part 2 runs the lab INP guard.
  `e2e-functional` runs the eight Playwright projects (chromium and webkit, desktop and mobile, each with a components project); the webkit projects and chromium-mobile select tests by the `@cross-browser` tag, and chromium-mobile also by `@mobile-visual`.
  The e2e jobs run in the `mcr.microsoft.com/playwright` image the lockfile pins (`__tests__/meta/ci-browser-install.test.ts`).
- `ai-eval.yml` reports `AI Eval`, a required status check, on every pull request. `AI Eval needed?` decides on every event, with no job-level `if`, no install and no secret.
  It succeeds with a logged reason for a fork, a closed PR and a diff that does not touch the LLM path (`scripts/ci/detect-changes.ts`).
  Otherwise it hashes the LLM content (`scripts/ci/ai-eval-hash.ts`) and passes when the hash equals the one of the merge base or when the last run of that hash passed, tracked with cache markers of the PR ref.
  Without that pass, adding the `ai-eval` label asks for `AI Eval paid run`, the only job that installs, reads the gateway secret and runs `pnpm ask:eval`; otherwise that job is listed as skipped.
  Both jobs hold one queue per pull request, so the markers are never read while a paid run is going, and the paid job reads them again before it pays. Every other event pays nothing: it leaves the commit status pending when the content was never evaluated, and fails it when its last eval did not pass.
  Two status jobs hold `statuses: write`, run no pull request code and post only for an open pull request into `main`. A fork cannot post a status, so there the check run of `AI Eval guard` is named `AI Eval`.
  An event Dependabot triggered never pays.
  Every API read fails closed.
  `__tests__/ci/ai-eval-workflow.test.ts` holds the shape.
- Unit tests run the real rate limiters, spending counters and interaction logs against `tests/support/fake-redis.ts`. The shared contract in `tests/support/redis-contract.ts` runs against both the fake and the Upstash client through the local Redis bridge. Script behavior outside that contract needs a separate integration test.
- `contact-redis` runs `pnpm test:redis` against a `redis:7-alpine` service on a push, a dispatch or a PR that touches contact code.
- `ci-gate` waits for the required jobs and reads the event, ref, head repository and `detect-changes` outputs from its env.
  Always-run jobs must report `success`; a job the run's own conditions require must also report `success`; any other job passes on `success` or `skipped`.
  `__tests__/ci/ci-gate-policy.test.ts` runs the real step for each event.
- `detect-changes` sets `app`, `ui`, `contact` and `ai` from `scripts/ci/detect-changes-paths.ts`. A changed file that no path set and no needs-no-job entry covers sets all four. Every git-tracked file must be covered, or `pnpm check:detect-changes-paths` fails.

Every other workflow is separate from `ci.yml` and outside `ci-gate`:

| Workflow                        | Trigger                                              | What it does                                                                                                   |
| ------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `codeql.yml`                    | push and PR to `main`, weekly, manual                | CodeQL analysis                                                                                                |
| `smoke.yml`                     | successful Production deployment                     | Probes `/api/healthz` on the deployment and the canonical host, checks that the canonical host serves the deployed commit and reads `/api/status`. It reads the deployment address with a GitHub identity token (header `x-vercel-trusted-oidc-idp-token`, never printed), and checks the security headers, the apex redirect, `/api/ask`, `/api/contact` and the 404 pages. The `indexnow` job pings IndexNow; the `report` job opens, updates or closes one issue |
| `mutation.yml`                  | weekly, manual, pull requests with changes outside Markdown and `docs/` | Stryker scores changed sources on pull requests and manual `changed` runs. Weekly and manual `full` runs mutate the configured sources (`stryker.config.mjs`) in 16 shards and judge the merged score. Both use `thresholds.break` from `stryker.config.mjs`. |
| `ai-eval.yml`                   | pull request                                         | The `AI Eval` required check                                                                                   |
| `ask-eval.yml`                  | manual                                               | `pnpm ask:eval` with publishing on, from `main` only, then a revalidation of the ask tag. A manual run with ids is a limited eval that publishes nothing |
| `github-city-refresh.yml`       | daily at 03:10 UTC, manual                           | Publishes the public pull request snapshot to Redis on `main` |
| `measured-refresh.yml`          | manual                                               | Refreshes the Measured data on the live site: runs the PSI refresh, marks the ask eval tag stale, or both      |
| `menu-shots.yml`                | successful Production deployment, daily, manual      | Takes the section menu pictures from the live site and uploads them, then `manifest.json`, to the release `menu-shots` |
| `menu-shots-freshness.yml`      | daily, manual                                        | Fails when the menu pictures are older than 36 hours or behind the deployed commit                             |
| `rollback-rehearsal.yml`        | weekly, manual                                       | Rehearses the revert step of a rollback in the runner only                                                     |
| `tool-pins.yml`                 | weekly, manual                                       | Fails when the gitleaks or semgrep pin trails upstream                                                          |
| `lockfile-resolution-probe.yml` | weekly, manual                                       | Resolves every dependency range without the lockfile                                                            |
| `high-risk-label.yml`           | pull request                                         | Adds or removes the `high-risk` label                                                                          |
| `claude-review.yml`             | `/claude-review` comment from an owner, member or collaborator | Opt-in review; never a merge gate or an approver (`REVIEW.md`)                                       |
| `claude.yml`                    | `@claude` comment from an owner, member or collaborator | Answers on issues and PRs with read-only tools; PR content is mounted from `pr-head` with instruction-shaped files stripped |

### Production deploy and rollback

Vercel deploys `main`. CI runs LHCI against its own local production server, not the Vercel URL. The production smoke workflow checks the deployed site; it does not undo a deployment.

Rollback is `vercel rollback <previous-url>`, then a revert pull request on `main`, then `vercel promote <new-url>` to restore automatic promotion. `rollback-rehearsal.yml` rehearses the revert weekly. See [Rollback](docs/handbook/review-merge-release.md#rollback).

### Agent configuration

`AGENTS.md` is the one instruction file for coding agents, and `CLAUDE.md` imports it.
`.claude/settings.json` holds the deny rules behind the zero-exception rules in `AGENTS.md`, with no hooks and no `defaultMode`.
It also asks before a merge, and `.codex/rules/merge.rules` does the same for Codex.
The `review-worker` agent serves the CI review job; the skills and rules serve that job and local sessions.
[docs/06](docs/06-ai-development.md#agent-files) lists them.

---

## 13. Cost controls

ASK spend is bounded by the dollar-denominated reservation in `features/ask/server/budget.ts` (section 6).
`ASK_ENABLED` disables inference independently of Redis; only `true`, or an unset or blank value, leaves it on.
Static content does not call the model.
Contact delivery uses Resend; PSI refresh runs once daily per `vercel.json`.
Hosting, provider plan limits and billing alerts are configured outside this repository.

---

## 14. Security

- CSP `connect-src 'self' https://va.vercel-scripts.com`. The browser calls only same-origin `/api/ask`, and the model call goes from the server to the AI Gateway, so no provider host is in the CSP.
- `next.config.ts` sets every security header statically. There is no per-request function in front of the app. [docs/05](docs/05-api-and-integrations.md#security-surface) lists the headers and the report-only probe.
- `script-src` keeps `'unsafe-inline'`, because the CSP is static and `/` is prerendered. `docs/adr/0016-content-security-policy.md` holds the reasons and revisit triggers.
  Inline script elements and style attributes stay allowed. The report-only probe tests `script-src-attr 'none'` and `style-src-elem 'self'` for a later phase.
- `/api/ask` and the `defineHandler` routes refuse a `Sec-Fetch-Site` that is neither `same-origin` nor `none` with 403, before any Redis call (`lib/server/fetch-metadata.ts`). Without that header they compare the `Origin` host with `Host`, and they answer 415 to a body that is not JSON. The two beacon sinks (`/api/log`, `/api/vitals`) do neither.
- Cron routes authorise through `requireCron(req)` (`lib/server/cron-auth.ts`), which compares the `CRON_SECRET` bearer in constant time and refuses a secret shorter than 16 characters.
- Fonts are self-hosted. `AI_GATEWAY_API_KEY` stays in Vercel env vars and a GitHub Actions secret for the eval workflows, never client-side.
- IP hashing and its salt are described in [docs/05](docs/05-api-and-integrations.md#security-surface).
- Contact payloads and ASK questions and answers are persisted; records hold no IP hash, and the hash is only a short-lived limiter and duplicate-question key name that the `ask rejected` and `ask refused` log lines also carry. Those requests store no row, and `ask request received` carries no hash, so the log never ties a stored question to it.
  ASK erasure uses `/api/log/forget`; Redis retention is bounded by TTLs.
  A delivered contact message is also an email in the owner's mailbox and in Resend's logs, which no TTL here reaches; the contact form's privacy line says so.

---

## 15. Routes and machine-readable surfaces

| Route                                                                        | Implementation                                                                                                                 |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                                                          | `app/(en)/page.tsx` renders `app/_composition/SiteHome.tsx`, the terminal homepage                                                    |
| `/summary`, `/cv`, `/privacy`                                                | RSC reading views, wrapped in `SiteShell` by the route; print hides the shell                                                                     |
| `/pt`, `/pt/cv`, `/pt/summary`, `/pt/privacy`                                | pt-BR twins of the home page and the reading views, in the `app/(pt)` root layout                                              |
| `/links`, `/links/en`                                                        | Localized link pages: `/links` in the `app/(pt)` root layout, `/links/en` in `app/(en)`                                        |
| `/design-system/*`                                                           | MDX documentation: tokens, components, enforcement, changelog, foundations and primitives, all listed in `ds-nav.ts`            |
| `/api/ask`                                                                   | Streaming POST handler                                                                                                         |
| `/api/city/[version]`                                                        | GET for the exact snapshot named by the home page |
| `/api/contact`                                                               | Contact POST handler                                                                                                           |
| `/api/contact-retry`, `/api/error-digest`, `/api/psi-refresh`                | Authenticated cron GET handlers                                                                                                |
| `/api/lighthouse`, `/api/healthz`, `/api/status`, `/api/erik.json`           | Scores, liveness, freshness and structured profile GET handlers; the first three have a per-IP route limit that fails open, and the edge limit covers all four        |
| `/api/log`, `/api/log/forget`, `/api/csp-report`, `/api/vitals`              | Error ingestion, ASK erasure, CSP report and field vitals POST handlers                                                        |
| `/api/measured-revalidate`                                                   | POST handler behind the cron secret that marks the measured data tags stale so the home page reads them again |
| `/api/mcp`                                                                   | MCP transport with `ask_erik` and `get_profile` tools                                                                          |
| `/sitemap.xml`                                                               | `app/sitemap.ts`: pages with language alternates and a `<lastmod>` each                                                         |
| `/robots.txt`, `/llms.txt`, `/.well-known/agent.json`, `/.well-known/ard.json`, `/.well-known/security.txt` | Public static discovery files. `ard.json` lists only real routes (`__tests__/meta/ard-manifest.test.ts`); `security.txt` is the RFC 9116 contact file and fails the test suite within 30 days of its `Expires` |
| `/shell-answers/[locale]`                                                      | Prerendered JSON with the terminal's local answers in one language, kept out of search |
| `/cities/[locale]`                                                             | Prerendered JSON with the cities the time zone search offers, named in one language, kept out of search |
| `/og.png`, `/og-pt.png`, `/erik-cunha-cv.pdf`, `/erik-cunha-cv-pt.pdf`        | Static social images and the downloadable CV, English and Portuguese                                                              |
| `/speculation-rules.json`, `/site.webmanifest`, `/b0fc20498b39f01ee4f87967b9bad487.txt` | Static prerender rule, web app manifest and IndexNow key                                                                         |

---

## Terms used

- **RSC**: React Server Component, a component that renders on the server and ships no JavaScript.
- **PPR**: Partial Prerendering, a static shell served at once with dynamic parts streamed in after.
- **LHCI**: Lighthouse CI, Lighthouse run in CI with pass or fail assertions.
- **PSI**: PageSpeed Insights, Google's API that returns Lighthouse scores for a public URL.
- **INP**: Interaction to Next Paint, the delay between an input and the next frame.
- **OIDC**: OpenID Connect, a signed identity token. Vercel's lets the deployed app call the AI Gateway without a stored key.
- **Argos**: the hosted service that compares Playwright screenshots against approved baselines.
- **Stryker**: the mutation testing tool; it edits code and checks that a test fails.
