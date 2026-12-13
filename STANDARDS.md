# Engineering Standards: erikunha.dev

> The canonical engineering bar for this repository. Every standard below
> names how it is enforced: a CI gate, a review checklist item, or culture.
> A rule with no enforcement is marked as such, deliberately.

This portfolio is itself the hiring pitch: code quality, architecture, perf
budgets, and accessibility are the product, not afterthoughts. The
chapters below are organized by domain. Each states the **rule**, the
**rationale**, and **how it is held**: the concrete mechanism that keeps the
rule true on every PR. Where a rule is held by culture rather than a gate, the
chapter says so plainly; an aspirational rule with no enforcement is a lie, and
this document does not tell them.

---

## 1. Rendering & Architecture

**Rule.** React Server Components are the default. Every section renders on the
server, statically generated at build time, shipping zero JavaScript unless it
genuinely needs the client. Client islands exist by exception only: the app
shell and its navigation chrome, the hero boot and system-failure animations,
the interactive shell, the contact form and timezone panel, the DAW mixer
controls, the role and tagline typewriters, the scroll type reveal, the Matrix
rain and CRT overlay, the footer counters, the error boundaries, the
to-top button and the render-nothing vitals reporter. Every file under `app/`, `components/` and `lib/`
that carries `'use client'` is named `*.client.ts(x)` (or lives under a
`client/` directory), except Next's own `error.tsx` route files and the root
`app/global-error.tsx`, whose names the framework fixes. The home is prerendered whole:
no section reads the request, and the ask and PageSpeed reads are `use cache`
components filled while the page renders. The
interactive shell's streaming answer renders _through_ React: no out-of-tree
DOM nodes, no `document.createElement` + `appendChild` into a React-owned feed,
no per-chunk `textContent` mutation inside an `aria-live` region React controls.

**Rationale.** RSC-default is the single largest lever on the JS budget: static
sections cost nothing on the wire. The client boundary must be _visible_ in
review, a `.client.tsx` rename forces the author to acknowledge they are
shipping JavaScript. Out-of-tree DOM mutation inside a React-owned subtree is a
reconciliation hazard: React can clobber the manually-inserted node on its next
render, and a screen reader on the `aria-live` region observes mutations React
never announced. Streaming through React state, coalesced one update per
animation frame, keeps the DOM React-owned and INP frame-bounded.

**Shell structure.** The shell island keeps its rules in pure modules under
`components/client/InteractiveShell/`: `transcript.ts` (`Line`, a union on `kind`;
the bounded `appendLines`; `formatRemaining`; `transcriptReducer` with the actions
append, remove, settle, forget-conversation and clear), `shell-input.ts`
(`parseShellInput`, `historyStepFor`, `isCompositionEnter`), `settled-lines.ts`
(`settledLines`, `failureForResponse`), `ask-request.ts` (`createAskRequest`: one
`AbortController`, aborted by stop and by unmount) and `receipt-view.ts` (the receipt
view reducer and `outcomeAction`). `InteractiveShell` owns
`useReducer(transcriptReducer)`; `useAskStream` and `usePrivacyCommands` dispatch
its actions. `useAnnouncer` (`lib/use-announcer.client.tsx`) serves the shell and
`ContactTimezone`; `useCountdown` (`lib/use-countdown.client.ts`) serves the receipt
wait; `useVisibleInterval` (`lib/use-visible-interval.client.ts`) runs the `StatusBar` clock
only while the tab is visible. `InteractiveShell.render-count.test.tsx` holds one render per keystroke and
per later streamed frame (two on the first).

**How it is held.** Mechanical gate: `scripts/gates/check-client-naming.ts`
(`pnpm check:client-naming`) runs in the `quality-fast` CI job and in the
`pre-push` hook. It fails the build if any `'use client'` file outside those
Next convention files is misnamed. It scans `app`, `components` and `lib`, not
`design-system/`. The hero boot loop mutates `textContent` through refs
(`components/client/HeroBootAnimation/HeroBootAnimation.test.tsx`), never per-keystroke state. The streaming-through-React contract is held by two guards:
`scripts/gates/check-shell-dom-writes.ts`
(`pnpm check:shell-dom-writes`, in `verify` and the `quality-fast` job) fails any non-test file
under `components/client/InteractiveShell/` that calls `document.createElement`, `appendChild` or
`insertAdjacentHTML`, or assigns `textContent` or `innerHTML`; its one allowlisted path is
`AnimatedPlaceholder.client.tsx`, the placeholder typewriter that writes through a ref and never
renders the answer. `InteractiveShell.stream-once.test.tsx` asserts each streamed frame appears
exactly once while the stream grows and after it settles. The root route's rendering mode is held by `ensureStatic = 'navigation'` on
`/` and `/pt`: a section that starts reading request data, or a cache life
too short to prerender, fails the build.

**Import direction.** `lib` imports neither `app` nor `components`;
`lib/rate-limit.ts` also imports nothing from `lib/ask` or `lib/eval`; `content`
imports only `content` and `zod`; `design-system` imports only `@/lib/cn`, `@/lib/join-class-names` and
itself. Biome `noRestrictedImports` overrides in `biome.json` enforce it
(`pnpm check`), and `__tests__/meta/layer-direction.test.ts` fails when an
override stops firing. `*.test.ts(x)` files are excluded, because tests drive
routes and components on purpose.

---

## 2. API & Server Boundary

**Rule.** Every JSON `/api/*` route returns one envelope:
`{ ok: true, requestId, data? }` on success, or
`{ ok: false, requestId, error: { code, message, issues? } }` on failure, with
an `X-Request-Id` header on every response. The processing order is fixed:
`cross-site check → rate-limit → bounded read → parse → validate → handle`. This is centralized in
`lib/server/route.ts` (`defineHandler`); routes own only their side effects and
business logic. `defineHandler` and `withRateLimit` log one `api request` event per
request (route, status, duration, outcome, request id, whether rate limited), with
no IP, body or query string. Every outbound external call (Anthropic, Resend, Redis) carries
an explicit timeout, including a mid-stream watchdog on `/api/ask`, not only a
connection-initiation timeout. Fail-open versus fail-closed is a deliberate,
documented choice per control: rate-limiting and identical-question dedup fail
_open_. Budget reservation fails _closed_: a Redis error returns
`allowed: false`, and `/api/ask` returns
its existing HTTP 503 budget-rejection JSON without starting a model call.

**Documented exemption.** `/api/erik.json` is intentionally _outside_ the
envelope. It is a machine-readable resume _document_, not an _operation_:
agent crawlers and recruiters fetch it expecting a plain JSON profile, and
wrapping it in `{ ok, requestId, data }` would break those consumers. It
therefore stays bare JSON. Being a static route, it has no per-request
handling, so it deliberately emits no `X-Request-Id`: a static route can only
mint a build-time constant, and a constant request id is observability theater
(see Ch. 9). `__tests__/erik-json.test.ts` asserts the bare shape and the missing header. The streaming `/api/ask` route is likewise not refactored
onto `defineHandler`: its response shape is intrinsically a token stream, not
an envelope. It still mints and exposes a request id.

The MCP protocol at `/api/mcp` delegates JSON-RPC parsing and Zod tool
validation to `mcp-handler`, outside `defineHandler`. `withBodyLimit`,
behind `withRateLimit`, rejects bodies over `MAX_MCP_BODY_BYTES` (4096 bytes) with HTTP 413 before
JSON parsing. It checks `Content-Length` before reading and counts streamed
bytes regardless of the header. Reading stops and the stream is cancelled
as soon as it exceeds the limit. The bound fits a 500-character `ask_erik`
question, including six-byte JSON escapes and the JSON-RPC envelope. A body
stream that fails mid-read returns `invalid_body`, HTTP 400.

**Rationale.** One envelope means the client tells success from failure without
per-route shape-switching, and every error is correlatable by `requestId`
across logs and the GDPR erasure flow. The fixed order means a jailbreak or
abuse attempt is rejected _before_ it consumes quota or reaches an upstream. An
explicit timeout on every external call means a hung dependency degrades to a
structured error instead of an open connection.

**How it is held.** Behavioral tests: `__tests__/route-handler.test.ts`
exercises `defineHandler` and asserts the envelope shape, the `X-Request-Id`
header, and the `rate-limit → parse → validate → handle` ordering by observable
behavior (not source inspection). `components/client/ContactForm/ContactForm.test.tsx`,
`__tests__/api-log-shape.test.ts`, and the `/api/ask` test suite assert the
envelope and error paths per route. The `erik.json` exemption is held by
`__tests__/erik-json.test.ts` and described here. The full surface is also covered by the required
`e2e-functional` CI job (`components/client/ContactForm/ContactForm.e2e.ts`,
`components/client/InteractiveShell/InteractiveShell.e2e.ts`,
`observability-smoke.spec.ts`).

---

## 3. Performance

**Rule.** The non-negotiable budgets: LCP ≤ 1.8s on desktop and ≤ 3.5s on mobile, INP < 200ms, CLS < 0.05.
Lighthouse must score Performance ≥ 95 on desktop and ≥ 90 on mobile, Accessibility = 100,
Best Practices ≥ 95, SEO = 100. Budgets are measured in the smallest _honest_ unit. Per-route first-load
JS is gated at 165.4 KB total; one gate, one quantity. App-owned JS (165.4 − the
measured 132.6 KB framework floor = **32.8 KB**) is _reported_ on every run but
never asserted: it is the total minus a constant, so gating it too would be a
second threshold on the same axis that could never fire on its own.
Any route that calls `headers()` / `cookies()` / `force-dynamic` and thereby
opts out of static generation requires an ADR entry in `DECISIONS.md`
justifying the cost. Same-origin page links prerender on hover through the
`Speculation-Rules` header (`prerender`, `moderate`); every load-time effect
(analytics, boot, typers, footer clocks) starts on activation through
`lib/prerender.client.ts`.

**Rationale.** A portfolio that is itself a Staff/Principal hiring artifact must
demonstrate the budgets it claims to enforce. The honesty clause matters: a
bundle gate set to a framework-inclusive number while a comment claims it
measures app-only JS is _theater_: it passes while telling a falsehood. The
same failure has a subtler form: a _second_ gate on a quantity derived from the
first by subtracting a constant. It prints a budget, it never fires, and the
printed number is not the ceiling that binds. The gate asserts one quantity it
can measure truthfully (per-route first-load total) and reports the app-owned
split beside it without dressing the report up as a gate.

**How it is held.** Mechanical gates: Lighthouse CI runs in `performance-desktop`
(`pnpm lhci`) and `performance-mobile` (`pnpm lhci:mobile`) and fails the
build on any category dropping below threshold. `scripts/gates/check-bundle-size.ts`
(`pnpm bundle-check`) gates the gzipped client-chunk total in CI: the exact
byte sum of every chunk, duplicates included, framework-inclusive, not an
app-only figure. `scripts/gates/check-route-js.ts` (`pnpm route-js-check`)
gates ONE per-route budget in CI: total first-load JS < 165.4 KB. It reports the
app-owned split (total minus the measured 132.6 KB framework floor, so 32.8 KB
of headroom) on every run without asserting it.
`pnpm gates:critical-bytes` holds each prerendered document and its render-blocking
stylesheets inside their committed network rounds, and `pnpm gates:flight-payload`
holds the RSC payload inlined in `/` and `/pt` under its committed brotli budget; both
run in the `build` job. The `force-dynamic` ADR rule is held by PR review against this chapter.

A performance change follows published Core Web Vitals guidance and web performance literature,
is measured before and after against the field metrics (LCP, INP, CLS) first, and may change the
design; motion, WCAG 2.2 AA, the budgets and every variant still bind (`DECISIONS.md` 2026-11-24).

---

## 4. Testing

**Rule.** Tests assert _behavior_, not _source_. A test must exercise observable
output: render the component and inspect the DOM, call the handler and inspect
the response, trigger the side effect and assert it happened. Reading
application source under `app/`, `components/`, `lib/`, or `scripts/` with
`readFileSync` to make a structural assertion (`.toContain`, `.toMatch` on file
text) is banned. The one permitted exception is a `readFileSync` carrying an
explicit `// behavioral-test-allow: <reason>` tag, used where the file itself
_is_ the artifact under test and the unit layer has no behavioral substitute: a
config/manifest read (e.g. asserting an installed dependency version from
`package.json`), or a built CSS asset whose effect (`content-visibility`,
`@keyframes`, `:focus-visible`) jsdom cannot evaluate. The tag forces the reason
to be stated and reviewed; an untagged source read fails the gate. Every API route, every kill switch, and every interactive client component
has a behavioral test. The functional cross-browser e2e specs are a _required_
CI job; no test is deleted without a behavioral replacement.

**Rationale.** A source-grep test gives false confidence: it passes if the
matched symbol appears in a comment or a dead branch, and it fails on an
innocuous rename even when behavior is unchanged. It tests the _shape of the
text_, not the _correctness of the program_. Behavioral tests fail when, and
only when, the guarantee actually regresses.

**How it is held.** Mechanical gate: `pnpm check:test-integrity`
(`scripts/gates/check-test-integrity.ts`) scans every test file and every script under
`__tests__/` or `tests/`, and fails if one reads application source via `readFileSync`
without the allow tag; it runs inside `pnpm verify` and CI. Kill switches and CSP
are covered by behavioral tests (`__tests__/ask/ask-killswitch-behavioral.test.ts`,
`__tests__/proxy-csp.test.ts`); no kill switch is verified by grepping source.
Cross-browser functional coverage is the **required** `e2e-functional` CI job
(chromium, chromium-mobile, webkit-desktop, webkit-mobile, and their four `-components` projects). A spec joins the webkit projects by tagging its tests `@cross-browser`; `__tests__/ci/e2e-matrix-coverage.test.ts` fails on a name-based selector or a partly tagged spec. Page-section
visual regression is gated in CI by `e2e-visual-chromium` (**required**; Linux Chromium rendering
is deterministic). The webkit projects do not run the visual spec and no webkit baselines are kept: webkit pixel
rendering varies from Chromium, and a darwin-only baseline that no CI job compares drifts unseen
(`__tests__/playwright-visual-projects.test.ts` holds the project set).

**Queries and input.** Find elements by role, label or text first. Reach for a class or data selector
only for a property no accessible query exposes. Type with `user-event`, except IME composition, where
`fireEvent` stays because `user-event` has no composition API. Assert with the `jest-dom` matchers
(`toBeInTheDocument`, `toHaveValue`), which `tests/mocks/rtl-setup.ts` registers for every test in the `dom` project (jsdom: every `*.test.tsx` and the `.ts` files in `DOM_TS_TESTS`); every other test runs in the `node` project with no DOM. Tests
that read the file system are sorted in [docs/handbook/static-test-triage.md](docs/handbook/static-test-triage.md).

**Mocks and browser setup.** A module mocked in more than one test file is mocked through a factory in
`__tests__/helpers/` (`modules.ts` for resend, logging, `streamText` results and stream drains;
`ask-route.ts` for the ask route; `shell.ts` to render and drive the shell), so one change to the
real module's shape is one change to its mock. A browser test sets its viewport from
`tests/e2e/_helpers/geometry.ts` (`WIDTH`, the named width sets, `VIEWPORTS`), never from a number;
`__tests__/meta/e2e-viewport-widths.test.ts` fails on a numeric viewport width in a spec. A browser
test takes `test` from `tests/e2e/_helpers/test.ts`, whose `page.goto` contains the
WebKit navigation stall (`DECISIONS.md` 2026-11-23) and whose browser context answers `**/api/vitals` with 204 (`tests/e2e/_helpers/vitals-stub.ts`; a spec that asserts the real beacon routes it on the page, which wins), and hands a browser it launches itself to
`guardBrowser` (it patches `newContext` and `newPage` on every browser; only WebKit pages get the wrapped `goto`); `__tests__/meta/e2e-navigation-guard.test.ts` fails a spec that does not. A CSS or
layout property jsdom cannot compute (an animation, a min-height) is asserted in a `*.e2e.ts`
file on the computed style, and a rule about which stylesheet owns a selector is a gate
(`pnpm check:css-ownership`), not a vitest file.

**Placement.** A unit test sits beside the module it covers, named `<module>.test.ts`. A test that
crosses modules or exercises a route goes in `__tests__/`, and a family of them goes in
`__tests__/<family>/`: `ask`, `contact`, `agent`. A repo invariant goes in `__tests__/meta/`. A
workflow test goes in `__tests__/ci/`. A script test goes in `scripts/__tests__/`. A browser test goes
in `tests/`, or in a `*.e2e.ts` file beside the component. No `__tests__` folder lives under `lib/`,
`components/`, `content/`, `evals/`, `design-system/` or `app/`.

**How placement is held.** `__tests__/meta/test-placement.test.ts` reads `git ls-files` and fails on a
tracked test under a `lib/**/__tests__/` folder, on an `ask-`, `contact-` or `agent-` file at the
`__tests__/` root, and on a `__tests__/` folder under `components/`, `content/`, `evals/`,
`design-system/` or `app/`.

---

## 5. Reproducibility & Dependencies

**Rule.** Every dependency in `package.json` (`dependencies` and
`devDependencies` alike) is pinned to a major-locked range (`^x.y.z`, or `~x.y.z`
where a minor bump would break a build-time invariant). Never `latest`, never
`*`, never a bare dist-tag. `next` is pinned tightly enough (a tilde range) that
a fresh install cannot resolve a new minor under the polyfill patch. The lockfile (`pnpm-lock.yaml`) is the source of truth;
CI installs with `--frozen-lockfile`. `zod` is `~`-pinned (patch updates only): its minor bumps
break type inference. `typescript` is held on the 6.x line (Dependabot ignores its
major): Stryker consumes the TypeScript JS API that TS7 removed.

**Rationale.** `latest` means a fresh `pnpm install` on a clean machine can jump
a major version and silently change behavior; `--frozen-lockfile` only masks the
drift until the lockfile is regenerated. Major-locking every dependency makes
the build reproducible across machines and across time, a property a Staff-bar
artifact must demonstrate, not merely claim. The tilde on `next` exists because
`patches/next@16.5.0.patch` is keyed to one exact Next version and rewrites two
Next-internal files (`scripts/__tests__/next-polyfill-patch.test.ts` fails when the key no longer matches the installed version), and a caret range could float `next` onto a new minor
whose polyfill layout the patch was never checked against.

**How it is held.** Mechanical gate: `scripts/gates/check-dep-pinning.ts`
(`pnpm check:dep-pinning`) rejects any `latest`, `*`, wildcard, or otherwise
unbounded spec, in dependencies and in `pnpm.overrides` alike (an override must be a `^` or `~` range). It runs inside `pnpm verify`, in the `pre-push` hook, and as the
`Dependency-pinning gate` step in the `quality-fast` CI job. Reproducibility
of the install itself is held by `pnpm install --frozen-lockfile` in CI.
`pnpm-workspace.yaml` sets `minimumReleaseAge`, so the installer refuses a
release younger than seven days, and the weekly `lockfile-resolution-probe.yml`
workflow opens an issue while a range cannot resolve inside that window.
The `test` CI job runs `pnpm audit --audit-level=moderate` on pushes and on
pull requests that change the lockfile.
`scripts/gates/check-dependency-vetting.ts` (`pnpm check:dependency-vetting`) requires an
entry in `dependency-vetting.json`, with a purpose and the recorded license, for every
direct dependency, fails when an installed license differs from the recorded one, and
rejects an install script on a package listed in neither `pnpm.onlyBuiltDependencies`
nor `pnpm.ignoredBuiltDependencies`. The
`dependency-review` CI job blocks high-severity advisories and GPL/AGPL licenses.

---

## 6. Content & Type Safety

**Rule.** All user-facing content lives in `content/*.ts` as typed TypeScript
modules, validated by Zod schemas (`content/schemas.ts`) at build time; the
build fails on any schema violation. Schemas are _tight_: every user-facing
label, heading, and text field is `.min(1)` (an empty string is a content
defect, and a defect must fail the build, not render blank); closed-set fields
use enums over free strings; URL and email fields use `.url()` / `.email()`. No
user-facing copy is inlined in `.tsx`: if copy is being typed into a component,
it belongs in `content/` instead.

**Rationale.** Content-in-TS gives the type system and Zod a chance to catch a
typo or a missing field before it ships. A loose `z.string()` on a heading lets
an empty string through silently; `.min(1)` turns that silent blank into a build
failure. Keeping copy out of JSX keeps the content layer the single source of
truth and keeps components purely presentational.

**How it is held.** Mechanical gate: `pnpm validate-content`
(`scripts/gates/validate-content.ts`) runs every content module through its Zod schema
and exits non-zero on any violation. A module a client component imports stays
Zod-free, so its schema is parsed in `content/_validate-client-content.ts`, the
single build-time parse site for client-consumed content. It runs inside
`pnpm verify`, in the `pre-push` hook, and as the `Validate content` step in the
`quality-fast` CI job. The "no copy in `.tsx`" rule is held by PR review
against this chapter.

---

## 7. CSS & Visual System

**Rule.** All brand colors and font definitions live in `app/css/theme.css` under a single `@theme {}` block, in five hue ramps named `signal`, `carbon`, `sage`, `gold` and `coral`. A token that only one component reads sits in that component's partial, in its own `@theme {}` block at the top, beside the rules that read it. Twelve role tokens (`--color-surface`, `--color-accent`, `--color-border` and the rest) alias its steps, and a site names the role it plays: `var(--color-accent)` in a stylesheet, `text-(color:--color-accent)` in a class string. A translucent wash of a role is a tint written one way, `color-mix(in srgb, var(--color-<role>) N%, transparent)` held in a named custom property: a tint two sites read is a role tint in `theme.css` (`--color-accent-tint-soft`, `--color-surface-tint-heavy`), and a tint one rule reads is a custom property in that rule or in its partial's `@theme` block. No Tailwind `/NN` alpha utility and no `color-mix` in a class string. A site mixed in `oklab` keeps `oklab` where `srgb` moves a measured channel. Standard Tailwind utilities handle all spacing, typography, layout, and responsive breakpoints. Complex CSS that cannot be expressed as utilities, CRT scanlines, phosphor glow, `@keyframes`, pseudo-element overlays, lives in `app/css/components-*.css` under `@layer components` as named classes (`.crt-scanlines`, `.signal-glow`, `.boot-cursor`). No CSS module files exist anywhere in the project. The palette is two semantic roles: `accent` (`--color-signal-500`, #00FF41) for headings/accents/large text only; `text` (`--color-sage-50`, #E6FFE6, 19.81:1 contrast on black) for body. The signal is never used for paragraph text: the design rule reserves it for headings, accents and large text, and `#00FF41` on black measures 15.38:1, so contrast is not the reason. `__tests__/signal-color-sentences.test.tsx` renders the sections and reading pages and fails when a stylesheet rule colours a class that carries a sentence with it. 1px borders, sharp corners.

**Rationale.** Tailwind v4 eliminates the authoring friction of typing raw `@media (max-width: 768px)` literals at every responsive override site. `md:` and `lg:` prefixes encode the breakpoint contract directly in the markup, colocated with the layout intent. `@theme` keeps every token in one file, readable by any senior frontend reviewer, with no build pipeline. PostCSS runs only as the `@tailwindcss/postcss` plugin; no other PostCSS transformations are applied.

**How it is held.** `scripts/gates/contrast-check.ts` reads the color tokens from `app/css/theme.css` and audits the text/surface pairs listed in the script against WCAG AA ratios (add a pair when a new combination ships). Layers run `theme, base, components, utilities, overrides`; print and forced colors live in `overrides`, so they need no `!important`. `pnpm lint:css-tokens` also fails a raw color in TSX, a primitive color outside `theme.css` that a role aliases, a removed ordinal palette name, an arbitrary value equal to a token, a tint written as a Tailwind `/NN` alpha utility or as a `color-mix(` outside a custom property declaration and an `@theme` token nothing consumes (in `theme.css` or a component partial); `scripts/gates/contrast-check.ts` audits the role pairs. Patterns that utilities cannot express become named classes in `@layer components` (`app/css/components-*.css`); CSS modules are rejected (see the exclusion list in `AGENTS.md`). Visual regression (`tests/visual/visual.spec.ts`) catches any layout shift from CSS changes. A CSS or layout change is verified by looking at the running page at desktop and mobile widths in a real browser before tests are written; that is convention held by `AGENTS.md`. ADR entries for CSS system changes live in `DECISIONS.md`.

**Co-authoring rule, where new CSS goes:** Tailwind utilities in JSX `className` handle all spacing, color, layout, typography, and responsive breakpoints. A named class in `@layer components` is required (not optional) when a pattern needs any of the following: `@keyframes` or `animation:`, pseudo-element overlays (`::before`/`::after`), `mix-blend-mode`, simultaneous coordination of 5+ CSS declarations on one element, or a CSS custom property local variable (`--var: value`). Everything else is a Tailwind utility. When in doubt: if it can be expressed as 1-4 utility classes, it stays in JSX. Files: `base.css` for element defaults, `crt.css` for CRT overlay effects, `animations.css` for `@keyframes`-heavy section animations, `print.css` for the print view, `forced-colors.css` for forced-colors mode, `components-*.css` partials for everything else (one partial per surface, imported from `app/globals.css`; the `@import` order is the cascade order within a layer). New CSS nests only when its file is rewritten, and a new primitive sizes itself with container queries. A family of controls shares one base class and reads its variants from `data-*` attributes: `.btn` in `design-system/components/Button/Button.css` (pulled in by `components-buttons.css`) holds the border, target size, focus ring, hover, disabled state and motion once, `data-variant` and `data-size` override only what differs, and `Button` renders the class and the attributes with no class map, no `tailwind-merge` and no `cva`. A primitive's own rules sit in `design-system/components/<Name>/<Name>.css`, which the partial that owns the surface pulls in with `@import`, so the `@import` order stays the cascade order. `CmdLine`, `Field`, `StatTile`, `TerminalPanel` and `WindowChrome` have no CSS file: they are utilities in the component.

**Breakpoints and sizes.** Viewport tokens (`--viewport-*` in `theme.css`) are in rem, and a stylesheet writes `theme(--viewport-md)` in a media query. Queries are mobile-first: a layout query closes below a step with a range, `(width < theme(--viewport-md))`, and a rule that needs another condition on top applies at `min-width` and undoes at the next step, because a `not` nested inside parentheses is dropped by older Safari. A content fold that belongs to one component is a named viewport token, not a literal. A size is a micro-scale step (`--spacing-hair` to `--spacing-node`) or written in rem: a class string carries no arbitrary `[Npx]`, and a stylesheet keeps px only for `0px` and a 1px hairline.

**Writing new CSS:**

- Reach for a role token first (`--color-surface`, `--color-border`, `--color-accent`, `--color-text-muted`, `--color-focus` and the rest of the twelve in `app/css/theme.css`). In a class string write the role as `text-(color:--color-accent)`; the `color:` hint is required in the `text-` and `border-` namespaces and used everywhere for one shape. Use a primitive step only where no role fits: the lint fails a primitive that a role aliases.
- Tailwind's default palette, radius and shadow scales are reset, so `bg-red-500`, `rounded-lg` and `shadow-md` emit nothing. Use the project's tokens (`rounded-control`, `shadow-glow`, the color ramps).
- Spell the MOTION switch only through `motion-off`, `motion-on` and `reveal-motion-on`, in a utility (`motion-off:animate-none`) or as `@variant` in a stylesheet.
- Split a comma list into one rule per selector before nesting a variant in it. Tailwind groups the list in `:is()`, and a pseudo-element inside `:is()` is invalid, so the browser drops the rule.
- A test of a motion or variant rule reads the compiled stylesheet (`compiledStylesheet` in `__tests__/helpers/css-rules.ts`), not the source.

---

## 8. Accessibility

**Rule.** WCAG 2.2 AA across the whole site. Lighthouse Accessibility scores
exactly 100. Every interactive client component has a behavioral accessibility
test asserting tab order, focus visibility, keyboard activation, and screen-
reader announcement. Streaming UI emits discrete DOM nodes per chunk that React
owns, never a `textContent` mutation on a shared node inside an `aria-live`
region. All CRT motion effects are disabled while the MOTION switch is off (`body[data-motion="reduce"]`).

**Rationale.** A11y is a unit test, not a final-phase audit: a regression in tab
order or a missing `role="alert"` is a behavior change and should fail like any
other behavior change. The streaming-node rule is both a performance and an a11y
constraint: a shared mutated node makes the `aria-live` region announce
unpredictably; discrete React-owned nodes announce cleanly.

**How it is held.** Mechanical gates: the axe-core scan (`tests/a11y/axe.spec.ts`,
the `axe-core a11y scan` step in `performance-mobile`) fails the build on any axe
violation; Lighthouse CI gates the Accessibility category at 100 (Chapter 3).
Per-component behavioral a11y tests, for example
`components/client/ContactForm/ContactForm.test.tsx` (tab order, `role`/`aria-live` error
region, keyboard-activatable submit), `components/client/ContactTimezone/ContactTimezone.test.tsx`
(combobox roles, keyboard path and `aria-activedescendant`, minutes-only live region, named map, the link back to the message field) and `components/client/InteractiveShell/InteractiveShell.test.tsx`, which run
inside `pnpm test`. MOTION switch coverage (first visit on, off persists, no stylesheet or source reads the operating system preference) is exercised by `motion-switch.spec.ts`, `cross-cutting.spec.ts` and `__tests__/motion-single-switch.test.ts`.

---

## 9. Security & Privacy

**Rule.** No dead-code security theater: every CSP directive has a real
consumer or is deleted; every cache directive verifiably activates; every kill
switch has a _behavioral_ test, not a source-grep. PII is minimized: no
personal phone number, no private contact channel, in any machine-fetchable
surface. The `/api/ask` SYSTEM prompt and the public `erik.json` profile carry
email only. Prompt-injection defense is layered: a per-request 128-bit sentinel
wrapper is the primary guard, `isInjectionAttempt` (`INJECTION_RE` over role tokens, override
phrases, and `<|...|>` ChatML-style delimiters, minus quoted mentions) is defense-in-depth, and the
`<q SENTINEL>` tag wrapping tells the model the input is data. The Anthropic
budget cap fails _closed_.

**Rationale.** A CSP directive with no consumer, or a kill switch verified only
by grepping its symbol name, is _theater_: it looks like a control and
enforces nothing. A control is real only when a behavioral test proves it
activates. PII minimization matters because `/api/ask` and `/api/erik.json` are
deliberately public and crawlable; a phone number baked into the SYSTEM prompt
is a privacy leak on a fetchable surface.

**How it is held.** Mechanical: the CSP posture is held by the behavioral test
`__tests__/proxy-csp.test.ts` (asserts the static `headers()` in
`next.config.ts` carry the policy, shaped correctly) and
`tests/e2e/csp-report-delivery.spec.ts` (a forced violation reaches
`/api/csp-report` through the Reporting API); the report-only probe is held by
`__tests__/csp-report-only.test.ts` and `tests/e2e/csp-report-only-delivery.spec.ts`; the `/api/ask` kill switch is held by
`__tests__/ask/ask-killswitch-behavioral.test.ts` (calls the route with each
off-keyword and asserts the dependencies that should _not_ run were not
called); the SYSTEM prompt is held by `__tests__/system-prompt.test.ts` (asserts
no phone-number pattern, asserts the prompt still clears the 512-token Haiku 5.5 cache minimum).
The "no dead CSP directive" and "PII minimization" rules are also enforced by
PR review of any `app/api/` change; no gate blocks a push on that review. A PR that
touches this surface (the list in `scripts/ci/high-risk-paths.ts`) is labelled
`high-risk` by `.github/workflows/high-risk-label.yml`, so the review starts there.

---

## 10. Documentation & Decisions

**Rule.** Every file, function, and numeric budget named in `ARCHITECTURE.md`
must be verifiable against the live code: a doc claim that no longer matches
the codebase is a defect. Each decision in `DECISIONS.md` is one bullet that starts with its date and carries a
one-line reversibility note. The repo squash-merges, so no per-commit SHA survives on
`main` and pre-merge SHAs churn on every rebase. An entry that cites a PR cites the PR
number (e.g. `PR #185`), the stable reference to the single squash commit. There is one canonical
production host, `www.erikunha.dev`, used consistently for every
scheme-prefixed self-referential URL (`metadataBase`, `robots.txt` `Sitemap`,
`sitemap.ts` `base`, `og:url`, canonical, JSON-LD) because the apex
308-redirects to it; the bare string `erikunha.dev` remains the brand/identity
label (OG `siteName`, the page-`<title>` suffix, the MCP server `name`,
`@erikunha.dev` emails). Historical dated ADR text and superseded specs keep
their original wording (they record history, and history is not edited). The
one exception is a state that never reached `main`: a feature or variant added
and dropped on the same branch is deleted from the docs and ADR log before the
branch merges, not superseded, because `main` never had it.

**Rationale.** Documentation that drifts from code is worse than no
documentation: a reader trusts it and is misled. A portfolio that is a hiring
artifact cannot ship an `ARCHITECTURE.md` that describes a system that no longer
exists. A dated entry with a reversibility note makes a decision auditable and a revert precise,
and a PR number never goes stale under rebase or squash-merge the way a per-commit SHA does. One
canonical host removes the apex/www ambiguity (`public/robots.txt`, `app/sitemap.ts`
and the `metadataBase` in `components/RootShell.tsx` all ship `www.erikunha.dev`,
matching the apex → www redirect).

**How it is held.** PR review against this chapter is the primary mechanism: the
reviewer checks that doc claims still match code and that any new ADR carries its
date and reversibility note. Mechanical checks cover part of it:
`pnpm check:doc-drift` (the directory tree marked in `ARCHITECTURE.md` exists on
disk, and every `pnpm` script a doc names is in `package.json`), `pnpm check:component-docs` (every design-system component has a page under `primitives/` with a props table and a link from the components index),
`__tests__/meta/docs-name-real-tokens.test.ts` (the design tokens a doc names
are declared in the stylesheets), `__tests__/meta/docs-numbers.test.ts` (the README's
years, E2E project count, page count, coverage floor, Lighthouse thresholds and route count, and the
project card count in `ARCHITECTURE.md` and `docs/02-domain.md`), `__tests__/meta/docs-model-id.test.ts` (the
ask model every doc names),
`__tests__/docs-section-counts.test.ts` (the section and deferred-module counts in
`docs/README.md` and `ARCHITECTURE.md`), `__tests__/design-system-doc-counts.test.ts`
(the design-system component counts) and `__tests__/scroll-regions.test.tsx` (the scroll
region list in `docs/08-performance-and-accessibility.md`). No script verifies the
other files, functions and numbers that prose describes; that part is held by review,
and this chapter states the gap so it is not mistaken for coverage.

---

## 11. Developer Experience

**Rule.** The pre-commit hook is sub-second: it runs `pnpm check:staged` (Biome
lint + format on the staged files only, so a parallel writer's unstaged work cannot block
the commit) and a staged `gitleaks` scan, and the `commit-msg` hook runs
commitlint. The heavier gate runs in `pre-push`: the branch-name check, a refusal
to push the `main` ref, and `pnpm verify`. `pnpm verify` (alias `pnpm ci:local`)
is the named, single pre-PR command that runs the full local gate;
`pnpm ci:full` runs every check CI runs, one stage at a time; `pnpm ci:full --linux` adds the Linux WebKit and Chromium e2e stages in the CI Playwright image. Biome also enforces `noImportCycles`, `noNestedTernary` (tests exempt) and
`noLeakedRender`, plus the 2.6 rules listed in `__tests__/ci/biome-rules.test.ts`, which
fails when one of them stops being an error. CI gates are never disabled to merge: a failing gate means the
underlying issue is fixed, not the gate removed. Every dependency is installed
at the pinned range and `pnpm` is the only package manager.

**Rationale.** DX is measured in seconds per commit. A heavy per-commit hook
taxes every iteration and trains the developer to `--no-verify`; a sub-second
pre-commit plus a once-per-push heavy gate keeps the same safety net at a
fraction of the friction. "Never disable a gate to merge" is the load-bearing
cultural rule of the whole document: a gate that can be switched off under
deadline pressure enforces nothing.

**How it is held.** Mechanical: the two-tier hook strategy is enforced by the
git hooks themselves: `.husky/pre-commit` runs `pnpm check:staged` and `pnpm gitleaks:staged`
(`scripts/__tests__/check-staged.test.ts`),
`.husky/commit-msg` runs commitlint (scope required), `.husky/pre-push`
runs the main-ref and branch-name guards plus `pnpm verify`. `pnpm verify` is defined in
`package.json` as the composed chain (the `quality-fast` gates, then `test:coverage`; see
`docs/07-workflows.md`); a test fails when a
`quality-fast` CI step is in neither the chain nor the named CI-only list. The "never disable a gate"
rule is held by **culture** and by PR review; there is no meta-gate that can
prevent a gate from being deleted, only the standard that says it must not be.
GitHub `required_conversation_resolution` branch protection still holds the conversation state.
The repository's own backstop is the review: a review runs against the pull request before the
merge, with every matching skill applied and every blocking finding answered.

---

## 12. Design System

**Rule.** Brand design tokens (colors, signal glow stops, font families) are authored in `app/css/theme.css` under `@theme {}`, the single source of truth consumed by Tailwind's utility-class generator at build time. Tokens one component owns sit in that component's `components-*.css` partial. Standard Tailwind scale handles spacing (`p-4`, `gap-5`), typography (`text-sm`, `text-base`), duration (`duration-200`). Z-index values, keyboard focus rings, letter spacing and the viewport widths of media queries are named tokens in `theme.css` (`--z-*`, `--focus-ring`, `--tracking-*`, `--viewport-*`); `pnpm lint:css-tokens` rejects a literal z-index and a hand-written focus ring. The token reference page is `app/(en)/design-system/tokens/page.mdx`; its tables, and the ones on `foundations/spacing-borders`, render from `theme.css` through `TokenTable`, so a page never copies a value. Every primitive component lives under `design-system/components/<Name>/` with `.tsx`, `.test.tsx`, `index.ts`, a section in `app/(en)/design-system/components/page.mdx` and its own page under `app/(en)/design-system/primitives/` with a props table (`pnpm check:component-docs` fails on a component without one). Components use Tailwind utilities directly; no `.module.css` files exist. Complex per-component visual patterns that cannot be expressed as utilities (pseudo-elements, `@keyframes`, complex box-shadow stacks) are added to `app/css/components-*.css` under `@layer components` as named classes and referenced by plain className strings. The text/surface pairs listed in `scripts/gates/contrast-check.ts` are audited for WCAG AA contrast in CI.

**Rationale.** Tailwind `@theme` is the design token source with zero build pipeline overhead: one source of truth, immediately recognisable to any senior reviewer, and live-verified by TypeScript autocomplete on every utility class.

**How it is held.** CI gates: (1) `scripts/gates/contrast-check.ts` audits semantic pairs against WCAG AA, (2) `pnpm lint:css-tokens` rejects raw color functions, literal z-index and hand-written focus rings outside `theme.css`, (3) `pnpm check:component-docs` fails if a primitive component lacks a `## ComponentName` heading in `app/(en)/design-system/components/page.mdx`. No CSS modules exist. Primitive visual baselines live in `tests/e2e/design-system-components.spec.ts`; CI ignores that spec on Ubuntu, so those baselines are darwin-only. An architecture review of any spec touching the design system is a convention that runs before the plan is written; no gate enforces it. ADR entries for design-system changes live in `DECISIONS.md`.

