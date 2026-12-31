# Performance & Accessibility

> Configured performance and accessibility checks, their measurement scope, and the rendering techniques they exercise.

## Performance budgets and measurement scope

| Metric                                                   | Desktop   | Mobile    |
| -------------------------------------------------------- | --------- | --------- |
| LCP                                                      | < 1.8s    | < 3.5s    |
| INP, p98 per control (lab guard in `tests/inp`, not LHCI) | < 200ms   | < 200ms   |
| CLS                                                      | < 0.05    | < 0.05    |
| TBT                                                      | < 200ms   | < 400ms   |
| JS gzipped / route, first-load total                     | ≤ 141.4KB | ≤ 141.4KB |
| JS gzipped, app-owned allowance (reported, not asserted) | ≤ 32.8KB  | ≤ 32.8KB  |
| Lighthouse Perf                                          | ≥ 95      | ≥ 90      |
| Lighthouse A11y                                          | = 100     | = 100     |
| Lighthouse Best Practices                                | ≥ 95      | ≥ 95      |
| Lighthouse SEO                                           | = 100     | = 100     |

See `lighthouserc.json` + `.mobile.json`, `scripts/gates/check-route-js.ts`, and `scripts/gates/check-bundle-size.ts` for enforcement.
The app-owned row reports total JS minus the measured 108.6KB framework floor.
The script stores that floor as a constant and rejects a lightest route more than 2KB below it.
Re-measure the baseline when framework changes make it stale.
The 141.4KB total preserves 32.8KB of app-owned allowance.
`bundle-check` adds the exact gzip bytes of every client chunk (copies count, no per-chunk rounding), caps the sum at 220KB (225,280 B) and cannot detect per-route regressions.
It also fails when the global error page does not ship in exactly one chunk.
Several chunks usually mean that `instrumentation-client.ts` no longer imports the page, and the shared modules are copied again.
No chunk means that the text the check looks for is no longer in the page.

`bundle-check` also prints how that sum splits into three groups, which add up to the total.
The groups are information and do not change the pass or fail result.

- `home first load`: the scripts that `/` and `/pt` list in `.next/diagnostics/route-bundle-stats.json`.
- `home on demand`: chunks those scripts name, directly or through other chunks. This is what the home can ask for, including failure paths, so a normal visit downloads less.
- `outside home`: every other chunk.

`bundle-check` exits 2 when that file is missing or unreadable, lacks `/` or `/pt`, or names a chunk that is not on disk.

`bundle-check` also caps the files traced into each server function at 6,000,000 B (6 MB, uncompressed).
It reads every `.nft.json` under `.next/server`, prints the largest one, and fails when a route has no trace to read or a traced file is missing.
A path computed at run time can make Next trace the whole source tree.

## The four byte gates

| Gate                        | Measures                                                  | Limit                                      | Protects against                                                         | Does not see            |
| --------------------------- | --------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------ | ----------------------- |
| `pnpm bundle-check`         | gzip sum of all client chunks, largest server trace       | 220KB, 6 MB                                | total growth: dead code, duplicate copies, on demand code, function size | who downloads each byte |
| `pnpm route-js-check`       | gzip sum of each route's listed first-load chunks         | 141.4KB                                    | growth in the first-load chunks                                          | runtime downloads       |
| `pnpm gates:critical-bytes` | network round trips for the document and blocking CSS     | `scripts/gates/critical-bytes.budget.json` | a slower first paint on mobile                                           | JavaScript              |
| `pnpm gates:flight-payload` | brotli size of the React payload inlined in `/` and `/pt` | `scripts/gates/flight-payload.budget.json` | a heavier HTML document and more hydration work                          | client chunks           |

## Home JavaScript transfer

`tests/e2e/journeys/home-transfer.spec.ts` runs only in the Chromium project.
The test uses a production build and a fixed 390 x 844 viewport for both `/` and `/pt`.
Before scrolling, it sums the encoded JavaScript response bodies the page and worker receive.
The `guardBrowser` fixture stubs `/api/vitals`, which disables HTTP caching. Each repeat transfer counts again.
Each visit has its own **158,413 B** limit, based on **156,413 B** measured on each route plus a **2,000 B** margin.

`pnpm route-js-check` gzips the chunks listed in the build diagnostics. The browser test also catches scripts requested at runtime, such as an island that starts loading at hydration.
After a framework or layout change, repeat the comparison in [ADR 0034](adr/0034-on-demand-islands.md#revisit-triggers).

## Paying for new client code

A pull request that adds client code states its measured cost, in the sum and per route, and the room measured on `main`.
It merges only after that measured room covers the cost.
A pull request that adds text or a prop to the server tree of `/` or `/pt` also states the `gates:flight-payload` result.

When the cost does not fit, the same pull request pays for it, in this order:

1. Do the work on the server, or pass data through props. Props count only if `gates:flight-payload` still passes.
2. Remove a duplicate copy or dead code that the gate report shows.
3. Make a cut to existing client code that has been measured and accepted.
4. Only then, propose a new budget with before and after measurements, approved by the maintainer. See [ADR 0014](adr/0014-performance-budgets.md).

## Rendering techniques that support LCP


Levers:
- **Static-first.** `app/_composition/SiteHome.tsx` composes RSC sections for `app/(en)/page.tsx` and `app/(pt)/pt/page.tsx`; their code/data never ship.
  Only `AppShell` chrome + named islands hydrate.
  `next.config.ts` turns on `cacheComponents`, and the routes that must stay fully static (`/`, `/pt`, `/cv`, `/summary`, `/links`, `/links/en`, `/pt/cv`, `/pt/summary`, `/privacy`, `/pt/privacy` and the design-system layout) export `ensureStatic = 'navigation'`, so a read of `connection()`, `cookies()`, `headers()` or uncached data fails the build; `__tests__/meta/ensure-static-routes.test.ts` holds the list.
- **Page links prerender on hover.** A `Speculation-Rules` header from `next.config.ts` points at `public/speculation-rules.json`: `prerender` at `moderate` eagerness for same-origin page links, never `/api/*`, files, query links, the current page, `nofollow`, `_blank` or `download`.
  Analytics, the hero boot, the typers and the footer clocks wait for `prerenderingchange`.
- **Hero outside Suspense.** The LCP element is in the prerendered shell, never gated on a dynamic boundary.
- **One stylesheet entry per page group.** The home sections, the reading views, the links pages and the design-system docs each have their own entry in `app/css/`, so no page blocks on another group's rules. `docs/04-components-and-state.md` lists the entries. The production build can still merge small stylesheets into a shared chunk, so measure the built CSS of a route before and after a change here.
- **Motion state before paint.** The inline script that `RootShell` renders through `FirstScript` (`lib/motion/motion-bootstrap.ts` holds this part) sets `body[data-motion]` from `localStorage['erik.motion']`; the script does not read the operating system preference. With scripting off, a `prefers-reduced-motion` CSS rule stops animation and transition.
- **Deferred modules.** The below-the-fold sections counted by `DEFERRED_SECTION_COUNT` use `content-visibility` through `Module`, with a reserved estimated height.
- **Lazy islands.** The shell and contact form ship their markup in the HTML. [Each island loads its own chunk](../ARCHITECTURE.md#client-islands) when its gate opens. `pnpm gates:flight-payload` caps the props they carry.
- **MatrixRain** caps at 22fps, starts on idle and draws in a worker through `OffscreenCanvas` where the browser supports it.
  The frame governor (`features/motion/ui/CRTOverlay/frame-governor.ts`) lowers the CRT effects on a device that cannot draw them (`html[data-crt-level]`).
  While the section menu locks scrolling, the rain, CRT animations and frame governor pause. The rain and frame governor wait for a visible tab before resuming. Closing the menu preserves the motion setting.
  With motion on, the menu animates the preview scan, the strip marker and the line next to the selected section. The menu sets their animation and transition values so the motion variant applies to the menu element, outside the pseudo-element selectors.
  The hero boot dialog, the shell placeholder and the links tagline typing pause while the tab is hidden or they are off screen.

## Layout techniques that support CLS

No section reads the request, so the CLS risk is a placeholder that is taller or shorter than what replaces it: the Suspense fallbacks of the Measured blocks, the lazy islands and the deferred modules. Mitigations:
- **Per-section fallback choice.** The DAW mixer renders both variants with no fallback and CSS shows one; Measured retains its metric loading placeholders, which the prerender swaps inside the same document.
- **Section order** is the DOM order at every width: no CSS `order` reorders a section, because keyboard and screen reader order follow the DOM (WCAG 2.4.3).
  `check:section-order` fails on any `order` declaration in a `#sec-*` rule, and `tests/e2e/layout/section-visual-order.spec.ts` compares the rendered top-to-bottom order with the DOM order at 320, 390, 768 and 1280px.
  The same script also fails when a `#sec-*` selector in a shipped stylesheet matches an id no source renders, so a deleted section cannot leave dead rules behind.

## Live performance, self-reported


`features/measured/server/lighthouse-scores.ts` fetches Google PageSpeed Insights for the live URL and caches scores for 25 hours in Redis.
A hit costs one Redis command per strategy; the last-good copy (kept 7 days, then the unavailable state shows) is read only when the fetch fails or the cache read is slow, writes run after the response, and a PSI failure is remembered in memory for a minute.
The daily `/api/psi-refresh` cron refreshes them; `/api/status` reports stale PSI data (`stale` true when `meta:psi-last-run` or either strategy score record is missing or older than 25 hours).
`features/ask/server/metrics.ts` reads `ask:eval:latest`.
ASK data is marked stale when its published model is not `ASK_MODEL` or is absent, never by its age, and PSI uses its cache TTL.
Missing data displays loading, pending or unavailable states rather than zero scores.
Valid timestamps use semantic `time` elements.
The ASK and PSI headings reserve room for the date and the localized stale indicator while their data loads.
An unparseable ASK timestamp remains visible as raw text with a timestamp-unavailable label.
`VitalsReporter` sends field LCP, INP and CLS from visitors to `/api/vitals` ([05](./05-api-and-integrations.md#api-route-table)).

## Accessibility architecture

Target: WCAG 2.2 AA. Lighthouse accessibility and axe checks enforce their configured audit sets, not complete conformance.

| Concern             | How it's handled                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Color contrast      | Two-role text discipline: `--color-accent` (`--color-signal-500`) for headings, accents and large text, never paragraph text; `--color-text` (`--color-sage-50`) for body. `lint:contrast` parses `theme.css` and checks documented pairs against AA                                                                                                                                                                                                                                                                                                                                                                                                               |
| Forced colors       | `app/css/forced-colors.css` (imported once, in `globals.css`; one `@media (forced-colors: active)` block inside `@layer overrides`, the last layer) covers Windows high contrast. The browser replaces author colors, drops `box-shadow`, `text-shadow` and gradients, and paints backgrounds as `Canvas`, so a control that showed its boundary or state only through those loses it. The block hides the CRT overlays, the guitar photo tint and scanlines and every `canvas[aria-hidden]` (the rain; `visibility`, because the canvas sets `display` inline), and draws meaning with system colors and border styles, never with color alone. **Current** is a `Highlight` double border at `--forced-state-width` plus an underline (nav, drawer, design-system nav, language switch); the phone dock marks it with a `Highlight` top border. **Pressed** (`aria-pressed="true"`) is a `Highlight` border at the same width plus an underline. **Primary** actions (design-system `Button` with `data-variant="primary"`, `HIRE`, send, `ctz-propose`, the contact channel CTA) are a `ButtonText` double border at that width in bold, and secondary ones keep the 1px border. **Focus** is one `Highlight` outline at `--forced-state-width` and `--forced-focus-offset` on every `:focus-visible`, so focus (an outline) never looks like current (a double border) or pressed. Filled indicators (the `meter-fill` hook and the mixer and guitar segments) are `Highlight`, empty ones (`meter-dim` and its twins) a dotted `ButtonText` outline, and alert segments and status dots `CanvasText`. The traffic-light dots of `WindowChrome` get a `ButtonText` border and distinct fills. The timezone overlap cells are `Canvas` with a `GrayText` hairline, `Highlight` when inside the overlap and a thick `ButtonText` outline in the shared row. The hero country is underlined. SVG shapes take `currentColor` (so an icon inside a link follows `LinkText`) and `Canvas` for knob faces; none keeps a theme color. `GrayText` marks only disabled controls, unavailable timezone cells and the dim land of the map. The `overrides` layer is declared after `utilities`, so these rules outrank Tailwind utilities with no `!important`. No `forced-color-adjust: none`. Held by `tests/e2e/layout/forced-colors.spec.ts` (chromium project, `forcedColors: 'active'`; computed-style reads, no screenshots, because Chromium drops the emulation on screenshots taller than the viewport), which also pins the default computed styles of the same elements. axe runs there without `color-contrast`: it reads author colors against the forced canvas and reports a contrast the user never sees |
| Motion              | With scripting on, the `MOTION` switch (`body[data-motion]`) is the one control: a first visit starts on even when the operating system asks for reduced motion, and off disables all CRT/JS animation and every CSS animation and transition; the choice persists in `localStorage` (`erik.motion`); the switch is an `aria-pressed` button in `DesktopTopbar` from 1280px, and the section drawer carries an `aria-pressed` row, first under the drawer head, whose accessible name is its visible label `MOTION` and whose state word (`ON` or `OFF`) sits in an `aria-hidden` span, so the row reads `MOTION: ON` on screen and `MOTION` plus the pressed state to assistive technology, at every width; on Portuguese pages the label is `ANIMAÇÃO` and the state word `SIM` or `NÃO` |
| Semantics           | sections are `<section>` with an `<h2>`, named via `aria-labelledby` (`Module`); stat tiles are `<dl>`; the Hero headline is a real heading; the two root layouts set `<html lang>` (`en-US` for the `(en)` group, `pt-BR` for the `(pt)` group, from `SITE_HTML_LANG`), so screen readers pick the voice per page                                                                                                                                                                                                                                                                                                          |
| Language            | the language switch is a pair of links carrying `aria-current="page"`, never a toggle, rendered by one `LocaleSwitch` (two outlined buttons on the small size, 44px on touch and 36px on a fine pointer, the current language marked by a full-signal border and an underline, never the solid HIRE fill, each screen-reader-only language name carrying its own `lang`; the desktop topbar renders the pair at the medium size as topbar actions, the same box as VIEW_CV, the current one with the signal border and the other with the quiet border); the interactive shell's local command replies are English text and carry `lang="en"` on the Portuguese page. The switch is in the header on every page: the desktop topbar and the phone title bar both render it, the `/links` chrome bar has none, `/cv`, `/summary`, `/privacy`, the home and `/links` link each language to its twin, and a page without a twin (the design system, the 404 pages) links each language to its home. The server HTML already carries the pair for a visitor without JavaScript: each page hands `SiteShell` its own route, which the shell uses for the `Suspense` fallback of the switch and of the topbar's current-page link, so `/cv` ships `/cv` and `/pt/cv`, `/links` ships `/links/en` and `/links`, and `/links` marks its own topbar link `aria-current="page"` before hydration |
| Keyboard            | a skip-to-content link; `:focus-visible` rings in `base.css`; the desktop DAW mixer opens with a skip link (`.mixer-skip-link`, shown on keyboard focus) that moves focus past its faders, knobs and buttons; DAW faders, knobs and VU meters expose keyboard slider controls (all four arrows, Home, End, PageUp and PageDown, one rule in `lib/dom/slider.ts`); the knob also steps by a tap on the upper or lower half of its dial (WCAG 2.5.7), and every drag control declares `touch-action` so a touch drag is not cancelled by a page scroll; About Responsibilities and retry-code regions support keyboard scrolling; the section drawer is a modal `<dialog>` (the platform makes the page inert while it is open, Escape closes it, and it stops being modal as soon as it starts to close, so the page takes input during the exit slide, while the closing panel is `inert` and takes no focus) that traps Tab inside the panel, keeps the focused item clear of its sticky head with `scroll-padding-top` (WCAG 2.4.11) and returns focus to a rendered trigger when it closes                                                                                                                                                                                                           |
| Live regions        | Hero identity is static; About `RoleTyper` hides animated text and announces completed roles through a polite live region; the shell log is `role="log"` with a separate polite status line for announcements; its privacy receipt sets `aria-live="off"` so state changes are not read twice, uses `role="status"` for the pending line and `role="alert"` only for a forget that failed; `ContactForm` errors use `role="alert"` and its status line (waiting, sending, marked fields, failed send) is the one polite `role="status"` region of the form; `ContactTimezone` keeps its region empty until the visitor picks a zone, then announces the place and both local times once (minutes only), and the zone search announces its match count through an always-rendered status region; every copy button announces through a status region outside the button |
| Forms               | `Field` synthesizes `aria-describedby` for errors; contact opens with a visible "All fields are required" line (WCAG 3.3.2), uses custom client validation with a focused alert summary linking to invalid fields, plus server re-validation; the timezone search has a visible label that stays while the visitor types, and its placeholder is only an example                                                                                                                                                                                                                                                                                                                                                                                                                             |

Text size: in a browser with container queries, the top bar, the title bar and the bottom bar adapt from 100% to 200% text, so no control ends off screen, cut or over another.
On wide screens the page links and the motion switch move to the section menu once they no longer fit in the top bar.
On a narrow phone at large text the bottom bar takes two rows.
There, and on a short screen such as a phone held sideways, the status bar is not drawn and the title bar is no longer pinned: it scrolls away until it has keyboard focus.
The thresholds are lengths in `rem`, so they follow a text size set in the browser and one set on the root element.
A browser without container queries (Safari before 16, Chrome before 105, Firefox before 110) gets none of the changes above.
It keeps the pinned header and the one-row bottom bar at every text size, so the header menu stays on screen, while other controls can still end off screen at large text.
Two changes apply there too: the tighter spacing of the bottom bar on a narrow screen, and the status bar top padding, which scales with text.
Below the tablet width the offline notice sits under the pinned bars and covers the page; where the title bar is not pinned, the notice takes its own place in the page above the title bar and scrolls with it.
`tests/e2e/layout/header-large-text.spec.ts` and `bars-large-text.spec.ts` hold this.

Per-component behavioral a11y tests live alongside components.
The axe gate covers the home in both languages, the six reading views (`/cv`, `/summary`, `/privacy` and their `/pt` twins) at desktop and 390px, contact errors, the open drawer, the timezone list, the offline notice, design-system routes and both links locales.
Label-in-name (WCAG 2.5.3) and landmark scans run on chosen routes.
Every tag-based scan uses `wcag2a`, `wcag2aa`, `wcag21aa` and `wcag22aa` (`AXE_PROFILE_TAGS`).
The CRT effects are all `aria-hidden` + `pointer-events:none`, so the decorative layer is invisible to assistive tech.

The section scroll containers listed below use `tabIndex={0}` and expose the `region` role (About uses named semantic `<section>` elements).
Each has its own accessible name from the `SCROLL_REGION_LABELS` map in `content/section-labels.ts`, kept distinct from the parent section's name so no two landmarks share a name.
Keyboard users can tab into these containers and scroll with arrow keys.
`base.css` applies a `:focus-visible` outline using `--color-signal-500` to elements with `tabindex="0"`.
The live scroll regions, with the accessible name each one exposes:
- `sec-responsibilities`: Responsibilities (scrollable)
- `sec-readme`: README code

Responsibilities and retry code belong to the About section; the label validation maps both regions to that parent.
Responsibilities keeps its wrapping rows and allows horizontal scrolling if content still overflows.
The interactive shell's scrollable log already has its own tab stop and accessible name.
The footer's scrollable connection table contains keyboard-focusable links.
The list above is checked against `SCROLL_REGION_LABELS` by `features/home/about/ui/About/About.scroll-regions.test.tsx`, so a region the code drops cannot stay in this doc and a new one cannot go undocumented.

## Screen guarantees

Widths are in CSS pixels. Home, reading, links and 404 cover both languages unless a row names a specific route.

| Guarantee | Pages and widths | Proof |
| --- | --- | --- |
| No sideways scroll (WCAG 1.4.10) | home, reading, links, 404, design system index and tokens at 320, 390, 768, 1024, 1280, 1440 and 1920 | `tests/e2e/layout/safe-zone.spec.ts` checks the header edges and the centred 404 column. Both privacy pages also run at 320 in `tests/e2e/layout/mobile-reflow.spec.ts`. |
| No sideways scroll in the design system | pages in the pager at 320, 390, 768, 1024 and 1280 | `tests/e2e/layout/design-system-shell.spec.ts` |
| No sideways scroll after a crash | route and global errors on `/` and `/pt` at 320 and 390 | `tests/e2e/journeys/server-error-recovery.spec.ts` |
| At 200% zoom the menu button stays visible and keyboard focus stays at least partly visible (1.4.4, 2.1.2, 2.4.11) | home, reading, links and 404 at 640x400 and 720x450 | `tests/e2e/layout/zoom-spacing-sweep.spec.ts` |
| Text spacing without sideways scroll or clipped text (1.4.12) | home, reading, links and 404 at 320 | `tests/e2e/layout/zoom-spacing-sweep.spec.ts` checks the page and focused skip links. `tests/e2e/layout/dock-text-spacing.spec.ts` checks dock labels. |
| Text stays visible after a terminal answer with text spacing applied | `/` and `/pt` at 320 | `tests/e2e/layout/answered-shell-spacing.spec.ts` |
| A typed line that wraps under text spacing shows every character (1.4.12) | `/` and `/pt` at 320 | `tests/e2e/layout/type-reveal.spec.ts` |
| axe finds no violation in the audited scope | listed pages at 390 and 1280, plus the route error's main region at 390 | `tests/a11y/axe.spec.ts`, `tests/e2e/journeys/server-error-recovery.spec.ts` |
| Headings and landmarks match the accessibility snapshot | `/`, `/cv`, `/links` and `/design-system` | `tests/e2e/contracts/aria-structure.spec.ts` |
| Page content sits inside landmarks | `/`, `/pt` and `/design-system` at 390 and 1280 | `tests/a11y/landmark-best-practice.spec.ts` |
| One keyboard focus ring (2.4.7) | `/`, `/links`, `/design-system` and both 404 pages at 390 and 1280 | `tests/e2e/layout/focus-ring-uniform.spec.ts`, `tests/e2e/layout/focus-rings.spec.ts` |
| Visible links cover both sample points for a 44px target | project companies and metrics on `/`, company and community headings on `/cv`, and navigation on `/design-system/components` at 390 | `tests/e2e/layout/touch-targets.spec.ts` uses `elementFromPoint` 20px above and below the centre, allowing 2px per side. |
| Standalone links are at least 24px tall (2.5.8) | metrics on `/` and component navigation on `/design-system/components` at 1280 | `tests/e2e/layout/target-size-minimum.spec.ts` |
| Each 404 exit meets the touch target in both dimensions | both 404 pages at 320, 390, 768 and 1280 | `tests/e2e/layout/error-pages-alignment.spec.ts` checks width and height. `tests/e2e/layout/error-pages-fit.spec.ts` also checks height at 320. |
| No endless animation with MOTION off (2.2.2) | home, reading, links, 404 and the `Badge` page at 1280, plus the canvas rain on `/` | `tests/e2e/journeys/motion-off-sweep.spec.ts`, `tests/e2e/layout/motion-animations.spec.ts`, `features/motion/ui/MatrixRain/MatrixRain.e2e.ts` |
| Main controls work with MOTION off | `/` at 1280 (section link, copy, command, language, MOTION) and 390 (menu, to top) | `tests/e2e/layout/motion-off-controls.spec.ts` |
| A typed link title is underlined on hover and keyboard focus, MOTION on and off (1.4.1) | `/` at 1280 | `tests/e2e/layout/typed-link-underline.spec.ts` |
| No visible button that requires JavaScript, excluding submit and native popover controls | home, reading, links, selected design system pages and the English 404 at 375 and 1280 with JavaScript off | `tests/e2e/contracts/no-js-controls.spec.ts` |
| No sideways scroll without JavaScript | `/pt`, reading and links at 320, plus the terminal note on `/` | `tests/e2e/contracts/no-js-reflow.spec.ts`, `tests/e2e/contracts/shell-nojs.spec.ts` |
| The address follows a section jump and drops the section id back at the top | top bar, dock and menu; every way to the top | `features/chrome/ui/SectionNavigation/sectionScroll.dom.test.ts`, `features/chrome/ui/ToTopButton/ToTopButton.test.tsx` |

The clipping check in `tests/e2e/_helpers/cut-text.ts` reads each drawn line of text and the placeholder of each empty field. The spacing sweep repeats the check for each skip link that takes focus.

The check waits two animation frames before reading clip paths. A scroll-driven reveal can report no clip until the browser computes its first frame. If a reveal clips text, the check scrolls it into view, measures it again and restores the scroll position.

It reports:

- a line that leaves a box with `overflow: hidden`, `overflow: clip` or paint containment (`contain`);
- a line that leaves an `inset()` clip path, and any line under a clip path of another shape;
- a line that leaves the page on either side;
- a placeholder wider than its input, taller than its text area, or in a field that one of the boxes above cuts.

It does not report:

- text under another element or layer;
- text that `::before` or `::after` generate;
- text hidden by a mask, by the old `clip` property or by a rounded corner of an `inset()` clip path;
- a value typed in a field, or a font set only on `::placeholder`;
- text that a scroll container keeps out of view, because the reader can scroll to it.

The helper lists the boxes that cut text on purpose and gives a reason for each.

On each home page, the two zoom widths have separate tests. Both start at 320 with extra text spacing. The wider case also checks reflow and the menu at 640 before moving to 720.

The keyboard walk uses Tab (Alt+Tab in WebKit) to reach visible, enabled controls in the tab order. One visit covers a named radio group. The camera can move again once focus leaves the city. The walk checks which tags are available while focus is among them, including tags that light up only on focus. The focus check reports a control that has zero opacity, unless it is a checkbox or a radio that its label draws, and a control that is hit at none of five points of each of its boxes. A layer that takes no pointer counts as a cover only when its background colour is opaque: an image, a gradient or an `inert` layer of that kind is not read.

Accepted gaps:

- The route error screen above 390 uses the same page container as the pages proved above.
- The global error has no dedicated URL. The browser test triggers it in the root layout. It checks reflow only at 320 and 390 and skips the axe scan for this screen.
- The design system is an internal reference. Zoom skips it, the text spacing check reads only cut text on the pages its navigation lists, at 320, and the motion sweep covers only its `Badge` page.
- `/pt` and `/links/en` share components and style sheets with the pages that prove the focus ring.
- Reading pages use the same global focus ring as the pages that prove it.
- A 404 page puts focus on its heading, so its focus ring walk does not reach the top bar. The other pages prove the same top bar.
- WCAG 2.5.8 accepts a link inside a sentence, so no sweep covers target size on every page.
- The MOTION switch is one and does not change with width (`__tests__/css/motion-single-switch.test.ts`).
- Without JavaScript only the English 404 is swept. The Portuguese one renders the same component.

## Verification scope

Both Lighthouse configs collect `/`, `/cv`, `/summary`, `/privacy`, their `/pt` twins, `/links`, `/links/en` and every design-system page.
Every URL uses its config's shared assertions, which also include time to interactive (2500ms desktop, 4500ms mobile).
Each URL is collected three times per config, and each assertion judges the median of its three values (`aggregationMethod: median`), so one slow or fast run does not decide it.
`__tests__/meta/lighthouse-aggregation.test.ts` fails when the run count or the aggregation changes.
The INP assertion is disabled in both configs, because navigation-mode Lighthouse loads a page and never interacts with it, so it has nothing to time.
`__tests__/meta/lighthouse-budgets.test.ts` fails when an assertion is lowered, warned or turned off, keeps the two INP audits off, and pins the lab guard below to the web-vitals threshold and to a mobile CPU slowdown of at least 4x.

INP is held by a lab guard, `tests/inp/inp.spec.ts`, which runs in part 2 of the `performance-mobile` job after Lighthouse mobile (`pnpm playwright test tests/inp`, Chromium only).
It runs on the production build with the CPU slowed by the `cpuSlowdownMultiplier` of `lighthouserc.mobile.json` (4x, read from the file so the two cannot drift), and drives these controls with real input events: the shell input (typing and submitting), the MOTION toggle (the drawer one at 412px and the top bar one at 1280px), the section menu (open and close), the contact fields (typing) and the mixer knob (drag and arrow keys).
A page-side `PerformanceObserver` reads Event Timing from 16ms up, the events of one interaction are grouped by `interactionId` and charged the longest of them, as the web-vitals library does, and the 98th percentile is ranked against the native `performance.interactionCount` of the measured window, so interactions below 16ms stay in the sample. When the chosen rank was never reported, the score reads as at most 16ms. Each budget scenario must record at least 10 native interactions.
A control fails when its 98th percentile interaction takes 200ms or more, or when the run cannot be judged: too few native interactions, dropped Event Timing entries, or inconsistent snapshots of the measured window.
The fixed gaps between inputs are the cadence under measurement: fast interactions leave no entry to wait on, and waiting for idle would change the input delay.
An extra test in the spec puts a 300ms busy handler on the menu button and requires the meter to read it over the threshold, so the guard cannot pass blind.
The arithmetic lives in `tests/inp/interaction-timing.ts` and is unit-tested in `__tests__/e2e-helpers/inp-interaction-timing.test.ts` (the web-vitals rule) and `__tests__/e2e-helpers/inp-interaction-population.test.ts` (native count, upper bound and rejected runs).
The shell keystroke check in `tests/e2e/journeys/cross-cutting.spec.ts` and the streaming check in `tests/e2e/journeys/shell-stream-responsiveness.spec.ts` stay as finer guards. Their timed tests carry the `@timing` tag and run in one worker with nothing beside them (`docs/07-workflows.md`).
The lab guard measures a throttled lab CPU on a runner, not the real-user INP that `/api/vitals` collects.
These automated checks do not establish complete WCAG conformance or real-user INP.
The route-JS checker separately evaluates every route emitted in the build manifest.

Mobile reflow, reading views, error states and no-JavaScript recovery run in desktop and mobile Chromium and WebKit.
