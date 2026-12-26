# Engineering Standards: erikunha.dev

> The engineering rules for this repository. Each chapter states a rule and how it is held: a CI gate, a review checklist item or culture. A rule held by culture says so.

---

## 1. Rendering and architecture

**Rule.** React Server Components are the default.
Every section renders on the server, statically generated at build time, and ships zero JavaScript unless it needs the client.
Client islands are the exception (the list is in `ARCHITECTURE.md` section 3).
Every `'use client'` file under `app/`, `components/`, `evals/`, `features/`, `lib/` and `design-system/` is named `*.client.ts(x)` or lives under a `client/` directory, except Next's `error.tsx` route files and `app/global-error.tsx`.
The home is prerendered whole: no section reads the request, and the ask and PageSpeed reads are `use cache` components.
The interactive shell's streaming answer renders through React: no out-of-tree DOM nodes, no `document.createElement` plus `appendChild` into a React-owned feed, no per-chunk `textContent` mutation inside an `aria-live` region React controls.

**Import direction.** `app` may import anything. `features` import `components`, `lib`, `content` and `design-system`, never `app` and never another feature; `features/home/*` is one feature. `components` import `lib`, `content` and `design-system`. `lib` imports `lib` and `content`. `content` imports no project code outside `content`; its only package is `zod`. `design-system` imports only `@/lib/class-names/cn`, `@/lib/class-names/join-class-names` and itself. Code outside `design-system` imports it through `design-system/index.ts`, or from a component folder `index.ts` when the barrel does not export the component or would ship unused components in the chunk. `evals` and the `server`, `model` and `wire` folders under `features/` import neither `app` nor `components`, and those folders import no React. `lib/rate-limit/rate-limit.ts` imports nothing from `features/ask` or `evals`. Only `features/ask/server` imports `ai` and `@ai-sdk/*`, outside `evals`. No module reached from a `'use client'` file is in a `server/` folder. Test files are excluded.

**What a feature exposes.** There is no `features/<name>/index.ts`; the path is the door. A UI component is imported through its folder `index.ts` when it has one. `server/` modules serve routes, Server Components, evals and scripts. `model/` and `wire/` are pure and hold the types both sides share.

**Where new code goes.** First yes wins: copy or a fact about the owner goes to `content/`; a route, metadata or a page that joins two features goes to `app/` (pages join in `app/_composition`; an `app/api` route may join); code used by one feature goes to `features/<name>/`; drawn UI used by two or more areas goes to `components/`; a visual primitive that knows nothing of the site goes to `design-system/`; anything else used by two or more areas goes to `lib/<topic>/`. Extract on the third real use that changes for the same reason.

**How it is held.**

- `pnpm check:client-naming` (`scripts/gates/check-client-naming.ts`) fails a misnamed `'use client'` file in `app`, `components`, `evals`, `features`, `lib` and `design-system`. It runs in `quality-fast` and `pre-push`.
- The hero boot loop mutates `textContent` through refs, never per-keystroke state (`features/home/hero/ui/HeroBootAnimation/HeroBootAnimation.test.tsx`).
- `pnpm check:shell-dom-writes` fails a non-test file under `features/ask/ui/InteractiveShell/` that writes DOM. The two typewriters, `AnimatedPlaceholder.client.tsx` and `TypedAnswerLine.client.tsx`, may write text and never HTML.
  `InteractiveShell.stream-once.test.tsx` asserts each streamed frame appears exactly once, and `InteractiveShell.render-count.test.tsx` holds one render per keystroke and none per streamed frame.
- `ensureStatic = 'navigation'` on the static routes fails the build when a section reads request data or sets a cache life too short to prerender.
- Import direction is held by the Biome plugin `scripts/boundaries/biome-plugin.mjs` (its `features-up` rule stops `features` importing `app`) and the `noRestrictedImports` overrides in `biome.json` (`pnpm check`), and by the edge counts in `pnpm check:ratchet`; `__tests__/meta/layer-direction.test.ts` and `scripts/__tests__/biome-boundaries.test.ts` fail when a rule stops firing. `__tests__/meta/client-server-boundary.test.ts` holds the client to server rule. The package limit of `content`, a one level relative import out of `content` or `design-system`, an import of `design-system` from `lib`, how code outside `design-system` imports it, the feature surface and where new code goes are held by review.

---

## 2. API and server boundary

**Rule.** Every JSON `/api/*` route returns one envelope: `{ ok: true, requestId, data? }` on success, `{ ok: false, requestId, error: { code, message, issues? } }` on failure, with an `X-Request-Id` header on every response.
The processing order is fixed: cross-site check, rate limit, content type, bounded read, parse, validate, handle (`defineHandler` in `lib/server/route.ts`).
Routes own only their side effects and business logic.
Every outbound external call (model, Resend, Redis) has an explicit timeout, including a mid-stream watchdog on `/api/ask`.
Fail-open versus fail-closed is a choice per control: rate limiting and identical-question dedup fail open; budget reservation fails closed (a Redis error returns HTTP 503 and starts no model call). The contact and ask limits are the exception: when the shared limiter throws or times out, each server instance enforces the same limit in memory ([ADR 0025](./docs/adr/0025-rate-limit-fallback.md)).

**Exemptions.** `/api/erik.json` is a machine-readable document, not an operation, so it stays bare JSON and emits no `X-Request-Id` (a static route can only mint a build-time constant).
`/api/ask` streams tokens and is not wrapped in the envelope, but it mints and exposes a request id.
`/api/healthz`, `/api/status`, `/api/lighthouse` and `/api/psi-refresh` answer success with bare JSON and no `X-Request-Id`.
`/api/csp-report` answers an accepted report with an empty 204 and no `X-Request-Id`.
`/api/mcp` delegates JSON-RPC parsing to `mcp-handler`, whose responses are not wrapped and carry no `X-Request-Id`; `withBodyLimit` behind `withRateLimit` rejects bodies over 4096 bytes with 413 before parsing.

**How it is held.** `lib/server/route.handler.test.ts` asserts the envelope, the `X-Request-Id` header and the ordering by observable behavior.
`app/api/log/route.shape.dom.test.ts`, the `/api/ask` suite and `features/contact/ui/ContactForm/ContactForm.delivery.test.tsx` assert envelope and error paths per route.
`app/api/erik.json/route.test.ts` holds the exemption.
The required `e2e-functional` job covers the full surface.

---

## 3. Performance

**Rule.** LCP ≤ 1.8s desktop and ≤ 3.5s mobile, INP < 200ms, CLS < 0.05.
Lighthouse Performance ≥ 95 desktop and ≥ 90 mobile, Accessibility = 100, Best Practices ≥ 95, SEO = 100. Per-route first-load JS is gated at 165.4KB total.
The app-owned part (total minus the 132.6 KB framework floor, 32.8 KB) is reported on every run and never asserted, because it is the total minus a constant.
A route that calls `headers()`, `cookies()` or `force-dynamic` and so leaves static generation needs a decision log entry.
Same-origin page links prerender through the `Speculation-Rules` header, and Vercel Analytics, the hero boot, the typers and the footer counters start on activation through `lib/dom/prerender.client.ts`.

A performance change follows published Core Web Vitals guidance, is measured before and after against the field metrics first, and may change the design. Motion, WCAG 2.2 AA, the budgets and every variant still bind.

**How it is held.**

- Lighthouse CI runs in `performance-desktop` (`pnpm lhci`) and `performance-mobile` (`pnpm lhci:mobile`). The lab INP guard (`tests/inp`) runs in `performance-mobile`.
- `pnpm bundle-check` gates the exact gzip byte sum of every client chunk; `pnpm route-js-check` gates per-route first-load JS.
- `pnpm gates:critical-bytes` and `pnpm gates:flight-payload` hold the document bytes and the inlined RSC payload against committed budgets. All of these run in the `build` job.
- The `force-dynamic` rule is held by PR review. `pnpm check:route-table`, in the `build` job, fails when `docs/generated/route-table.md` differs from the build.

---

## 4. Testing

**Rule.** Tests assert behavior, not source.
Render the component and inspect the DOM, call the handler and inspect the response, trigger the side effect and assert it happened.
Reading application source with `readFileSync` to make a structural assertion is banned, except with a `// behavioral-test-allow: <reason>` tag where the file itself is the artifact under test (a config or manifest read, a built CSS asset whose effect jsdom cannot evaluate).
Every API route, kill switch and interactive client component has a behavioral test.
No test is deleted without a behavioral replacement.
A test of a change asserts the new state (the new item, value, layout or behaviour), never that the previous state is gone. Absence is asserted only when absence is the required behaviour (no secret in a response, no JobPosting in the JSON-LD, a gate refusing bad input).
A claim of the form "held by X" is honest only after you break the property and watch X fail.

**Queries and input.** Find elements by role, label or text first; use a class or data selector only for a property no accessible query exposes.
Use `user-event` for keyboard and pointer input. For composition, assert the text the user sees after input settles.
Assert with the `jest-dom` matchers, registered by `tests/mocks/rtl-setup.ts` for the `unit-dom` project (jsdom: every `*.test.tsx` and `*.dom.test.ts`); the repo policy tests (`__tests__/meta`, `__tests__/ci`, `scripts/__tests__`) run in `policy`, and every other test runs in `unit-node`, except `*.redis.test.ts`, which `pnpm test:redis` runs in the `contact-redis` job.
Tests that read the file system are triaged in [docs/policy-test-ledger.md](docs/policy-test-ledger.md#static-test-triage).

**Mocks and browsers.** Mock the external service. Exercise the real limiter, deduplication, spending and persistence logic against the shared Redis fake. Use `spyOnLog()` to inspect or silence log output.
A browser API that jsdom lacks (`IntersectionObserver`, `ResizeObserver`, `matchMedia`, `Worker`), `fetch` and Redis each have one shared fake in `tests/support/`, and ask tests build their mock model with `features/ask/testing/ask-model.ts`.
Use `GOLDEN_FRAMES` from `features/ask/testing/golden-frames.ts` to compare the route response body with the bytes the shell and evaluation runner consume. Keep partial chunks separate when testing interrupted streams.
Call `recover()` before `flushall()` so an injected failure cannot block cleanup. Clear recorded calls after seeding. Exercise each new Redis command through `tests/support/redis-contract.ts` against both implementations.
Look up controls by role and accessible name, then by visible text. Use structural selectors for markup or styling that has no accessible equivalent. Keep the remaining counts by folder in `__tests__/meta/unit-query-folders.json`.

Control asynchronous work with a deferred promise or fake clock. Use fixed frames for stream decoding and vary byte boundaries independently of the expected output.
A browser test sets its viewport from `tests/e2e/_helpers/geometry.ts`, never from a number, and takes `test` from `tests/e2e/_helpers/test.ts` (it contains the WebKit navigation stall and stubs `**/api/vitals`). A browser test that launches its own browser hands it to `guardBrowser`. A CSS or layout property jsdom cannot compute is asserted in a `*.e2e.ts` file on the computed style.

**Placement.** A unit test sits beside its module as `<module>.test.ts`.
A test of one route or feature sits beside it. A cross-route API contract goes in `__tests__/api/`, a cross-surface stylesheet rule in `__tests__/css/`, a repo invariant in `__tests__/meta/`, a workflow test in `__tests__/ci/`, a script test in `scripts/__tests__/` or beside the gate, a browser test in `tests/` or a `*.e2e.ts` beside the component. The root of `__tests__/` holds only the cross-feature tests that `__tests__/meta/test-placement.test.ts` lists, and that list only shrinks.
No `__tests__` folder lives under `lib/`, `components/`, `content/`, `evals/`, `design-system/` or `app/`.

**How it is held.**

- `pnpm check:test-integrity` (`scripts/gates/check-test-integrity.ts`) fails an untagged source read, a focused test (`.only`), a test body with no assertion, a skip with no reason and a fixed real-time wait. It runs in `pnpm verify` and CI.
- Kill switches and the CSP have behavioral tests (`app/api/ask/killswitch-behavioral.test.ts`, `__tests__/api/proxy-csp.test.ts`).
- The `e2e-functional` job is required. A spec joins the webkit projects by tagging its tests `@cross-browser` (`__tests__/ci/e2e-matrix-coverage.test.ts`). Visual regression is gated by the required `e2e-visual-chromium`; webkit keeps no baselines (`__tests__/meta/playwright-visual-projects.test.ts`). When `ARGOS_TOKEN` is set, the visual spec also sends its captures to Argos.
- `__tests__/meta/e2e-viewport-widths.test.ts`, `__tests__/meta/e2e-navigation-guard.test.ts` and `pnpm check:css-ownership` hold the viewport, navigation and CSS-ownership rules.
- `__tests__/meta/test-placement.test.ts` reads `git ls-files` and fails a misplaced test.
- `__tests__/meta/git-listing-tests.test.ts` fails a test outside `__tests__/meta/`, `__tests__/ci/` and `scripts/__tests__/` that lists tracked files from its own folder: a mutation run copies the tests to an ignored folder, where that list is empty.
- The `unit-coverage` job merges the shards and checks the coverage thresholds of `vitest.config.ts`.
- `mutation.yml` runs Stryker weekly and on the files a pull request changes.

---

## 5. Reproducibility and dependencies

**Rule.** Every dependency in `package.json` is pinned to a major-locked range (`^x.y.z`, or `~x.y.z` where a minor bump would break a build-time invariant).
Never `latest`, `*` or a bare dist-tag. A prerelease is pinned exactly.
`next` takes a tilde range because `patches/next@<version>.patch` is keyed to one Next version.
`zod` is `~`-pinned (patch updates only: its minor bumps break type inference).
`typescript` is 7.x, which has no JS API. A script or test that parses source imports the compiler API from `@typescript/typescript6`.
The lockfile is the source of truth; CI installs with `--frozen-lockfile`.

**How it is held.**

- `pnpm check:dep-pinning` (`scripts/gates/check-dep-pinning.ts`) rejects `latest`, `*` and unbounded specs in dependencies and `pnpm.overrides`, and a caret range on a package in its tilde list. It runs in `pnpm verify`, `pre-push` and `quality-fast`.
- `scripts/__tests__/next-polyfill-patch.test.ts` fails when the patch key no longer matches the installed Next.
- `pnpm-workspace.yaml` sets `minimumReleaseAge` (seven days), `trustPolicy: no-downgrade` and `strictDepBuilds`. pnpm checks publish trust while it resolves a version (`pnpm add`, `pnpm up`), not on a frozen install, so `pnpm check:lockfile-trust [--base <ref>] [--all]` applies the same rule to the lockfile. It reads the public npm registry, so it needs network. It checks each `name@version` that is new, or resolves differently, against the merge base with `origin/main` (every one with `--all`) and exits 1 on a downgrade, 3 when it could not check. The `unit` job runs it on pushes and lockfile changes. A trust exemption names one exact version and has a decision entry. The weekly `lockfile-resolution-probe.yml` opens an issue while a range cannot resolve inside that window.
- `pnpm check:dependency-vetting` requires an entry with a purpose and license in `dependency-vetting.json` for every direct dependency, fails on a license that differs from the record, and rejects an install script on a package in neither `pnpm.onlyBuiltDependencies` nor `pnpm.ignoredBuiltDependencies`.
- The `unit` job runs `pnpm audit --audit-level=moderate` on pushes and lockfile changes. `dependency-review` blocks high-severity advisories and GPL or AGPL licenses.
- `pnpm check:tool-pins` fails when the gitleaks or Semgrep pin is behind its latest release. `tool-pins.yml` runs it weekly.

---

## 6. Content and type safety

**Rule.** All user-facing content lives in `content/*.ts` as typed modules, validated by Zod schemas (`content/schemas.ts`) at build time.
Schemas are tight: every label, heading and text field is `.min(1)`, closed sets use enums, URL and email fields use `.url()` and `.email()`.
No user-facing copy is inlined in `.tsx`.

**How it is held.** `pnpm validate-content` (`scripts/gates/validate-content.ts`) runs every content module through its schema.
A module a client component imports stays Zod-free and is parsed in `content/_validate-client-content.ts`.
It runs in `pnpm verify`, `pre-push` and `quality-fast`.
The no-copy-in-JSX rule is held by PR review.

---

## 7. CSS and visual system

**Rule.** Brand colors and fonts live in `app/css/theme.css` under one `@theme {}` block, in five ramps (`signal`, `carbon`, `sage`, `gold`, `coral`).
A token only one component reads sits in that component's partial.
Twelve role tokens (`--color-surface`, `--color-accent`, `--color-border` and the rest) alias the ramp steps, and a site names the role it plays: `var(--color-accent)` in a stylesheet, `text-(color:--color-accent)` in a class string.
A translucent wash of a role is `color-mix(in srgb, var(--color-<role>) N%, transparent)` held in a named custom property; a tint two sites read is a role tint in `theme.css`.
No Tailwind `/NN` alpha utility and no `color-mix` in a class string.
Tailwind utilities handle spacing, typography, layout and breakpoints.
No CSS modules.

Two roles color the type. `accent` (`--color-signal-500`, #00FF41) colors headings, accents and large text only. `text` (`--color-sage-50`, #E6FFE6) colors body text. The signal never colors paragraph text. Borders are 1px, corners sharp (no radius above 2px).

The background is pure black (`#000000`). JetBrains Mono, self-hosted through `next/font/local`, is the font everywhere except `h1`, which is Inter 900 through `--font-display`.

**Where new CSS goes.** Utilities in JSX `className` handle spacing, color, layout, typography and breakpoints.
A named class in `@layer components` is required when a pattern needs `@keyframes` or `animation:`, a pseudo-element overlay, `mix-blend-mode`, five or more coordinated declarations on one element, or a local custom property.
If it fits in one to four utilities, it stays in JSX.
Files: `base.css` (element defaults), `animations.css`, `print.css`, `forced-colors.css`, and one stylesheet per surface (the CRT layer sits in `features/motion/ui/CRTOverlay/CRTOverlay.css`), each beside its feature or component and imported from `app/globals.css` or a route entry in `app/css/` (`home.css`, `reading.css`, `links.css`, `design-system.css`) (the `@import` order is the cascade order within a layer).
A family of controls shares one base class and reads variants from `data-*` attributes (`.btn` in `design-system/components/Button/Button.css`).
A primitive's own rules sit in `design-system/components/<Name>/<Name>.css`, pulled in by `@import` from the partial that owns the surface.

**Breakpoints and sizes.** Viewport tokens (`--viewport-*`) are in rem; a stylesheet writes `theme(--viewport-md)` in a media query.
Queries are mobile-first: a layout query closes below a step with a range, `(width < theme(--viewport-md))`.
A size is a micro-scale step (`--spacing-hair` to `--spacing-node`) or rem.
A class string carries no arbitrary `[Npx]`, and a stylesheet keeps px only for `0px` and a 1px hairline.

**Writing new CSS.**

- Reach for a role token first. In a class string the `color:` hint is required in the `text-` and `border-` namespaces. Use a primitive step only where no role fits.
- Tailwind's default palette, radius and shadow scales are reset: `bg-red-500`, `rounded-lg` and `shadow-md` emit nothing. Use `rounded-control`, `shadow-glow` and the color ramps.
- Spell the MOTION switch only through `motion-off`, `motion-on` and `reveal-motion-on`.
- Split a comma list into one rule per selector before nesting a variant in it, because Tailwind groups the list in `:is()` and a pseudo-element inside `:is()` is invalid.
- A test of a motion or variant rule reads the compiled stylesheet (`compiledStylesheet` in `__tests__/helpers/css-rules.ts`).

**How it is held.**

- `scripts/gates/contrast-check.ts` audits the text and surface pairs it lists against WCAG AA. Add a pair when a new combination ships.
- `pnpm lint:css-tokens` fails a raw color, a primitive that a role aliases, a removed palette name, an arbitrary value equal to a token, a `/NN` alpha tint, a `color-mix(` outside a custom property declaration, an `@theme` token nothing consumes, a literal `z-index`, a raw px length, a hand-written focus ring, a class that equals a generated utility name and a legacy `-[var(--name)]` utility (write `-(--name)`).
- `__tests__/css/signal-color-sentences.test.tsx` fails when a stylesheet colors a class that carries a sentence with the signal.
- Visual regression (`tests/visual/visual.spec.ts`) catches layout shifts. A CSS or layout change is checked in a real browser at desktop and mobile widths before tests are written (convention, `AGENTS.md`).

---

## 8. Accessibility

**Rule.** WCAG 2.2 AA across the whole site.
Lighthouse Accessibility scores exactly 100. Every interactive client component has a behavioral accessibility test for tab order, focus visibility, keyboard activation and screen-reader announcement.
Streaming UI emits discrete React-owned DOM nodes per chunk, never a `textContent` mutation on a shared node inside an `aria-live` region.
All CRT motion effects are off while the MOTION switch is off (`body[data-motion="reduce"]`).

**How it is held.** The axe-core scan (`tests/a11y/axe.spec.ts`, in `performance-mobile`) fails the build on any violation.
Lighthouse CI gates Accessibility at 100. Per-component tests run inside `pnpm test`: `ContactForm.accessibility.test.tsx`, `ContactTimezone.combobox.test.tsx` and `InteractiveShell.streaming.test.tsx`.
The MOTION switch is covered by `motion-switch.spec.ts`, `cross-cutting.spec.ts` and `__tests__/css/motion-single-switch.test.ts`.

---

## 9. Security and privacy

**Rule.** Every CSP directive has a real consumer or is deleted.
Every cache directive verifiably activates.
Every kill switch has a behavioral test.
No phone number appears in the `/api/ask` system prompt or in `erik.json`. `erik.json` carries the email, and the prompt offers none. The phone number is published in the Person JSON-LD (`content/seo.ts`), in `public/llms.txt` and in the `wa.me` link.
Prompt-injection defense is layered: a per-request 128-bit sentinel wrapper is the primary guard, `isInjectionAttempt` (`INJECTION_RE`) is defense in depth, and the `<q SENTINEL>` wrapping tells the model the input is data. The output guard (`features/ask/server/output-guard.ts`) stops an answer that leaks the prompt or runs too long.
The model budget cap fails closed.

**How it is held.**

- `__tests__/api/proxy-csp.test.ts` asserts the static `headers()` in `next.config.ts` carry the policy.
  `tests/e2e/contracts/csp-report-delivery.spec.ts` proves a forced violation reaches `/api/csp-report`.
  `__tests__/api/csp-report-only.test.ts` and `tests/e2e/contracts/csp-report-only-delivery.spec.ts` hold the report-only probe.
- `app/api/ask/killswitch-behavioral.test.ts` calls the route with each off-keyword and asserts the dependencies that should not run were not called.
- `features/ask/server/system-prompt.facts.test.ts` asserts no phone-number pattern and that the prompt clears the 512-token cache minimum.
- "No dead CSP directive" and "PII minimization" are held by PR review of any `app/api/` change. A PR touching a path listed in `scripts/ci/high-risk-paths.ts` is labelled `high-risk` by `high-risk-label.yml`, except from a fork or Dependabot.
- The `gitleaks` and `semgrep` jobs of CI and the `codeql.yml` workflow scan the code.

---

## 10. Documentation and decisions

**Rule.** Every file, function and numeric budget named in `ARCHITECTURE.md` is verifiable against the live code; a claim that no longer matches is a defect.
A doc states what the system does now, never when or in which change it arrived.
Docs, diagrams and screenshots that describe a change are updated in the same commit.
Each decision is one bullet in the month file of its date under `docs/decisions/`; it goes at the top of the file, starts with its date and carries a one-line reversibility note. `DECISIONS.md` is generated from those files and `docs/adr/` by `pnpm decisions:index`, and `pnpm check:decisions-index` fails on a missing entry. A decision that a gate, a stack lock or a rejection depends on is an ADR in `docs/adr/`.
An entry that cites a PR cites its number, because the repo squash-merges and SHAs do not survive.
Historical dated entries keep their wording.
A state that never reached `main` (a feature added and dropped on the same branch) is deleted from the docs and the log before merge, not superseded.

There is one canonical production host, `www.erikunha.dev`, for every scheme-prefixed self-referential URL (`metadataBase`, `robots.txt` `Sitemap`, `sitemap.ts` `base`, `og:url`, canonical, JSON-LD), because the apex 308-redirects to it.
The bare string `erikunha.dev` stays the brand label (OG `siteName`, page-title suffix, MCP server `name`, `@erikunha.dev` emails).

A sentence that restates a gate (compiler, type, test, lint rule, CI check) is deleted: it is a second copy that drifts.

**How it is held.** PR review is the primary mechanism. Mechanical checks cover part of it:

- `pnpm check:doc-drift`: the directory tree marked in `ARCHITECTURE.md` exists on disk, and every `pnpm` script a doc names is in `package.json`.
- `pnpm check:component-docs`: every design-system component has a page under `primitives/` with a props table and a link from the components index.
- `__tests__/meta/docs-name-real-tokens.test.ts`: the design tokens a doc names are declared.
- `__tests__/meta/docs-numbers.test.ts`: the README's years, E2E project count, page count, coverage floor, Lighthouse thresholds and route count, and the project card count in `ARCHITECTURE.md` and `docs/02-domain.md`.
- `__tests__/meta/docs-model-id.test.ts`: the ask model every doc names.
- `app/_composition/SiteHome.section-counts.test.ts`: the section and deferred-module counts in `docs/README.md` and `ARCHITECTURE.md`.
- `__tests__/meta/design-system-doc-counts.test.ts`: the design-system component counts.
- `features/home/about/ui/About/About.scroll-regions.test.tsx`: the scroll region list in `docs/08-performance-and-accessibility.md`.
- `pnpm check:baseline-docs` and `pnpm check:route-table`: the generated tables in `docs/generated/`.

No script verifies the other files, functions and numbers that prose describes. That part is held by review.

---

## 11. Developer experience

**Rule.** The pre-commit hook is sub-second: `pnpm check:staged` (Biome on the staged files only) and a staged `gitleaks` scan.
The `commit-msg` hook runs commitlint.
The heavier gate runs in `pre-push`: the branch-name check, a refusal to push the `main` ref, and `pnpm verify:push`.
`pnpm verify:push` runs every static gate, then only the unit test files the pushed change can affect, and runs the full suite when that set is not certain. It warns about uncommitted files, which the push does not carry. A selected run checks no coverage threshold and does not replace `pnpm ci:full`. The rules are in `docs/07-workflows.md`.
`pnpm verify` (alias `pnpm ci:local`) runs the static gates first and the unit suite only when they pass. `pnpm verify:static` runs the static gates alone and never clears a push. The unit suite of `pnpm verify` and `pnpm verify:push`, and all of `pnpm ci:full`, queue on one machine lock.
`pnpm ci:full` runs the CI checks one stage at a time and lists the ones it does not run; `--linux` adds the Linux WebKit and Chromium e2e stages in the CI Playwright image.
Biome also enforces `noImportCycles`, `noNestedTernary` (tests exempt) and `noLeakedRender`, plus the rules in `__tests__/ci/biome-rules.test.ts`.
A gate is never disabled to merge: a failing gate means the underlying issue is fixed.
`pnpm` is the only package manager.

**How it is held.** `.husky/pre-commit` runs `pnpm check:staged` and `pnpm gitleaks:staged` (`scripts/__tests__/check-staged.test.ts`), `.husky/commit-msg` runs commitlint (scope required), `.husky/pre-push` runs the guards and `pnpm verify:push` (`__tests__/meta/pre-push-hook.test.ts`, `scripts/__tests__/push-selection.test.ts`).
`pnpm verify` runs the `quality-fast` gates and `typecheck`, then `test:coverage` (`docs/07-workflows.md`); `scripts/__tests__/ci-verify-parity.test.ts` fails when a `quality-fast` CI step is in neither the chain nor the named CI-only list.
Every gate is a row of `scripts/gates/manifest.ts`, which the verify chain and `pnpm ci:full` read; the lock list in `scripts/gates/ratchet.json` fails `scripts/__tests__/gate-manifest.test.ts` when a gate leaves the manifest without a retired entry that names a decision record.
What must be true before a change is finished, the review included: [Done means verified](AGENTS.md#done-means-verified).

---

## 12. Design system

**Rule.** Brand tokens are authored in `app/css/theme.css` under `@theme {}`; a token one component owns sits in that component's stylesheet.
Tailwind's scale handles spacing, typography and duration.
Z-index, focus rings, letter spacing and media-query widths are named tokens in `theme.css` (`--z-*`, `--focus-ring`, `--tracking-*`, `--viewport-*`).
The token reference page is `app/(en)/design-system/tokens/page.mdx`; its tables render from `theme.css` through `TokenTable`, so a page never copies a value.
Every primitive lives under `design-system/components/<Name>/` with `.tsx`, `.test.tsx` and `index.ts`, a section in `app/(en)/design-system/components/page.mdx` and its own page under `app/(en)/design-system/primitives/` with a props table.
Components use Tailwind utilities directly; patterns utilities cannot express become named classes in the stylesheet beside their owner, or in `app/css/components-*.css` when several owners share it.

**How it is held.** `scripts/gates/contrast-check.ts` audits semantic pairs against WCAG AA.
`pnpm lint:css-tokens` rejects raw color functions, literal z-index and hand-written focus rings outside `theme.css`.
`pnpm check:component-docs` fails when a primitive lacks a primitives page with a props table or a link from the components page.
Primitive visual baselines live in `tests/e2e/layout/design-system-components.spec.ts`; the `e2e-visual-chromium` job compares them on Ubuntu against `linux` baselines that the `update_visual_baselines` dispatch regenerates, and `__tests__/meta/snapshot-orphans.test.ts` checks the pair. Pushes and pull requests require both files for every component capture. Local runs and the unit job of a manual `update_visual_baselines` run accept a capture that has only its `darwin` file, so CI can generate the `linux` one.
An architecture review of a spec touching the design system runs before the plan is written (convention; no gate).

---

## 13. TypeScript and code shape

**Rule.** The rules below hold for new and changed code. Old code changes when a defect, a measured gain or a change cost asks for it, not to match this chapter.

**Function size.** Cognitive complexity stays at 15 or less and a function takes 4 parameters or less. Extract only when the name says more than the body. A long linear JSX tree stays whole.
Good: `preflightAsk` in `features/ask/server/preflight.ts` shows the order of the gates on one screen.
Bad: the `Turn` object of `useAskStream.client.ts` is passed between functions that each change it.
Held by Biome for the limits, by review for extraction.

**Names.** A name says the intent in whole words, a constant carries its unit, and one name does not mean two things in neighbouring modules.
Good: `queueForRetry` in `features/contact/server/submit.ts`.
Bad: `trackedFiles` means "files git tracks" in `scripts/lib/git.ts` and "files a page reaches" in `scripts/lib/sitemap-lastmod.ts`.
Held by review.

**Duplication.** One source for one piece of knowledge: a limit, a pattern, a key. Code that looks alike and changes for different reasons stays duplicated.
Good: `useDragSlider` serves the fader, the knob and the meter of the mixer.
Bad: an e-mail length limit declared only in the server schema, so the form accepted an address the API refused.
Held by a parity test for the contact rules, by review elsewhere.

**Impossible states.** Fields that cannot hold together become a discriminated union.
Good: `ContactSubmitAction` in `contact-submit-state.ts`.
Bad: `FailureDetail` in `settled-lines.ts` accepts `retryAfter` together with `retry`, and `retry` is then ignored.
Held by review.

**Boundaries.** Visitor input is `unknown` until the server checks it. The client shares constants with the server and ships no schema library. An outside response is checked when a wrong payload has no clear error path.
Good: `parseQuestion` in `preflight.ts` reads the body as `const rawBody: unknown`.
Bad: `fetchJson<T>` in `features/links/server/feed.ts` asserts the type of an outside response.
Held by the contact tests, by review elsewhere.

**Errors.** An expected outcome of the domain is a union. A broken invariant or an infrastructure failure throws. A `catch` that drops the cause needs a safe default. Where money is spent, fail closed.
Good: `submitContact` in `features/contact/server/submit.ts` answers `sent`, `queued`, `storage_failed` or `outbox_failed`.
Bad: a bare `catch {` in `useAskStream.client.ts` turns every defect into the same message.
Held by review and by the storage failure tests.

**Casts.** No `any`, no `as never`, no `!`. `as unknown as` only in test code and where the compiler cannot express the proof. `as T` on outside JSON counts as unchecked.
Good: annotate `unknown` and narrow, as `parseQuestion` does.
Bad: `postJson` in `lib/http/post-json.ts` returns `as T | null` with a `T` the caller picks.
Held by Biome for `any` and `!`, by review for `as`.

**Absence.** `null` means "looked and found nothing". `undefined` is an optional field. A new type uses no empty string or zero as a mark of absence.
Good: `fetchText` in `features/links/server/feed.ts` returns `string | null`.
Bad: `ref: ''` means "no reference" in `useContactSubmit.ts`.
Held by review; `exactOptionalPropertyTypes` holds the optional fields.

**Constants.** A number with meaning has a name with its unit. A fact both sides share lives in one module.
Good: `STATUS_CACHE_TTL_MS` in `app/api/status/route.ts`.
Bad: the key `meta:psi-last-run` is typed in the route that writes it and in the route that reads it.
Held by Biome `noMagicNumbers` for numbers, by review for the single source.

**Why.** Source carries no comments. The reason for an invariant goes into the name of a test, or into a record in `docs/adr/`. A change to an invariant that no test names adds that test in the same pull request.
Good: the test "answers queued and keeps the message when a stale read missed an id the cleanup finds pending".
Bad: the test "aborts the model call once the usage wait expires after the output guard ends the answer" says what happens and not why the code waits.
Held by `pnpm check:comments` for the comments, by review for the test name.

**Module size.** No line limit per file. Split a file when fixes keep landing in it or it changes for two reasons. A good module has a small door.
Good: `preflight.ts` hides the sequence of gates behind `preflightAsk`.
Bad: a split made only to reach a line count. `scripts/gates/lint-css-tokens.ts` is long and stays whole until a change asks for it.
Held by review.

**What did not run is not a success.** Code that could not measure, read, send or understand a value does not answer success. It fails, or falls to the closed state and warns. This covers gates, jobs, configuration keys and outside responses. Where the project chose to fail open (rate limit and dedup, chapter 2), the choice is recorded and it warns.
Good: `app/api/error-digest/route.ts` records the job run only with `if (!result.unsent)`.
Bad: the same route recorded the run even when the mail was not sent.
Held by a test of the "did not run" case.
