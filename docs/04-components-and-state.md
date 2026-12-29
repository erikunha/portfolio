# Components & State

> Component hierarchy, the section/island/primitive taxonomy, the design system, the CSS/token architecture and the state model.

## Component taxonomy

The directory tells you the layer:

| Directory                     | Role                            | Ships JS?                                 | Example                                                            |
| ----------------------------- | ------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| `features/home/**/ui`          | Home sections and nested groups | RSC, with client descendants where needed | `About`, `ProjectsSection`                                         |
| `features/*/ui/**`            | Interactive islands (`*.client.tsx`) | Yes                                  | `InteractiveShell`, `ContactForm`, `ContactTimezone`, `DawMixer/*` |
| `features/chrome/ui/**`       | Viewport chrome                 | Yes                                       | `AppShell`, `Dock`, `SectionNavigation`                            |
| `features/motion/ui/**`       | Ambient motion islands          | Yes                                       | `MatrixRain`, `CRTOverlay`, `GlobalMotion`                         |
| `design-system/components/**` | Reusable primitives             | Mostly No (RSC)                           | `Badge`, `Button`, `TerminalPanel`                                 |
| `features/links/ui/**`        | The `/links` and `/links/en` page, one folder per component, with its own `client/` islands | RSC, with `client/` islands    | `LinksPage`, `IdentityCard`, `TaglineTyper`, `NavProgress`         |
| `features/reading/ui/**`       | The `/cv`, `/summary` and `/privacy` reading views, one folder per component | No                    | `ReadingShell`, `CvPage`, `SummaryPage`, `PrivacyPage`, `ReadingSection` |
| `features/errors/ui/ErrorPages/**` | Route error, global error and not-found pages | Mixed (`*.client.tsx` for error boundaries) | `NotFoundPage`, `MissingRoute`, `ServerErrorMain`, `GlobalErrorPage` |
| `features/errors/ui/WaterNumber/**` | The drawn number of the error pages | Mixed (the water canvas loads on demand) | `WaterNumber` |

`app/_composition/**` composes the pages from the features (`RootShell`, the shared body of both root layouts, `SiteShell`, `SiteHome`, `RouteErrorPage`).

The folders in `components/` serve more than one feature: `BrandLink`, `BreakAfter`, `CompanyLink`, `ErrorBoundary`, `ExternalLink`, `Icons`, `KeepTail`, `LazyIsland`, `Module`, `NoscriptBar`, `OptimizedImage`, `PageMain`, `StatusDot` and `TerminalChromeBar`.

`scripts/gates/check-client-naming.ts` accepts `*.client.tsx`/`*.client.ts`, files inside a `/client/` directory, and App Router error convention files.
Inspect the client directive and imports when tracing a boundary.
Components commonly use a `Foo/` directory and `index.ts` barrel.
Vitest tests use `*.test.ts(x)`; component Playwright specs use `*.e2e.ts`.
`*Lazy` files are code-split wrappers: `ContactFormLazy`, `InteractiveShellLazy` and `ContactTimezoneLazy` use `React.lazy` through `LazyIsland`, and `MatrixRainLazy` in `features/motion/ui/MatrixRain/` uses `React.lazy` behind a hydration flag, so the server renders nothing for the rain (consumed by `GlobalMotion` from the root layout).

The naming gate scans `app`, `components`, `evals`, `features`, `lib` and `design-system`; `/client/` is an explicit directory-based exception.

### Page frames

Two root layouts exist and neither shares a parent: `app/(en)/layout.tsx` and `app/(pt)/layout.tsx` both render `RootShell` for their locale and set `<html lang>` (`en-US` or `pt-BR`).
Every route except the global error page wraps its content in `SiteShell` (in `app/_composition`; feature pages render content only), which supplies `AppShell` (the chrome) for that locale and route; the design-system layout also passes its section list to the drawer through `drawerExtra`.

| Route group | Routes | Frame |
| --- | --- | --- |
| Home | `/`, `/pt` | `SiteHome`: `Hero`, `ShellSection`, `About`, `ContactSection`, `AiMetricsSection` (Measured), `ProjectsSection`, `GitLogSection` (Career), `GuitarSection` (with the DAW mixer), `HottestTakesSection`, then `Footer`; the section ids and labels come from `content/section-registry.ts` |
| Reading views | `/cv`, `/summary`, `/privacy`, `/pt/cv`, `/pt/summary`, `/pt/privacy` | `ReadingShell` (`PageMain` inside `.reading-view`), filled by `CvPage`, `SummaryPage` or `PrivacyPage` |
| Links | `/links` (Portuguese), `/links/en` | `LinksPage` with the cached YouTube feed behind `Suspense` |
| Design system | `/design-system/**` | MDX pages under `app/(en)/design-system/` with their own layout and sidebar |
| Errors | unmatched paths, route errors, global errors | the `[...missing]` catch-alls call `notFound()` inside `MissingRoute`; `error.tsx` and `global-error.tsx` render `RouteError` and `GlobalErrorPage`, which read the locale from the path. Each screen is one centred column: the number, a title and one sentence whose phrases are the ways out. The 404 then names the asked path. The two 500 screens then show the warning, the site email as a `mailto:` link (`ErrorEmail`) and the reference id when there is one, side by side where they fit |

## Component hierarchy

The hierarchy reads in three parts: the shell chain, the chrome and the global motion, and the sections.

The shell chain:

```mermaid
flowchart LR
    page["page frame"] --> site["SiteShell (RSC)"] --> app["AppShell.client"]
    app --> main["PageMain (RSC)"] --> hero["Hero (RSC)"]
    app --> footer["Footer (RSC)"]
```

- Page frames: `SiteHome`, `ReadingShell`, `LinksPage`, the design-system layout, `NotFoundPage`, `RouteErrorPage`.
- `PageMain` renders `main#main-content`; the Hero sits inside an `ErrorBoundary` and owns its section. `HeroIdentity` holds the shared desktop and mobile identity, actions and `HeroStats` props; the boot and system-failure islands read typed hero-client copy.

The chrome and the global motion:

```mermaid
flowchart LR
    app["AppShell.client"] --> nav["SectionNavigationProvider"]
    nav --> drawer["SectionNavigation"]
    nav --> meter["PositionMeter"]
    nav --> chrome["chrome"]
    app --> offline["OfflineNotice"]
    root["RootShell (RSC)"] --> gm["GlobalMotion"]
    root --> vitals["VitalsReporter"]
```

- The chrome is `CRTOverlay` (6 layers), `DesktopTopbar`, `StatusBar`, `MobileTitleBar`, `Dock`, `ToTopButton` and `OfflineNotice`.
- `GlobalMotion` is mounted by `RootShell` in both root layouts and runs `MatrixRainLazy` (client only) and `TypeReveal`. `VitalsReporter` is mounted beside it and renders nothing.

The sections inside the error boundary:

```mermaid
flowchart LR
    eb["ErrorBoundary"] --> sec["terminal section (RSC)"] --> mod["Module (RSC)"]
    sec --> ds["design-system primitives"]
    sec -.->|some host| isl["client islands"]
    eb --> career["Career (GitLogSection)"]
    eb --> about["About (RSC)"]
```

- `Module` wraps a section with its CSS typing header.
- Primitives: `Badge`, `Button`, `CmdLine`, `NavItem`, `Panel`, `StatTile`, `TerminalPanel`, `WindowChrome`, `KbdKey`, `BrandIcon`, `Field`.
- Islands: `InteractiveShell`, `ContactForm`, `ContactTimezone`, the `DawMixer` controls (`Fader`, `Knob`, `Vu`, `Rms`), `HeroBootAnimation`, `RoleTyper`.
- Career owns its section and header. About owns its section and hosts the `RoleTyper` island; its responsibilities and retry code are named keyboard scroll regions.

### The section menu

The section menu is a full page modal dialog at every width.
It opens from the icon-only menu trigger (`Open menu`) or the dock `MENU` control, keeps Tab inside the dialog, and closes on Escape or the close control.
Closing it returns focus to the control that opened it.
A viewport change can stop that control from being rendered (the dock is `display: none` from 1024px), and focusing an element in a `display: none` subtree is a no-op.
In that case the menu falls back to the first rendered menu trigger.

The client renders the names, `View CV`, LinkedIn and the other pages, so they are in the served HTML and add nothing to the server component payload.
Without JavaScript the dialog opens as a popover and every link works.
The window, its sentence and the page strip come from the static route `/menu-view/<locale>`, read by `SectionMenu/follow.ts` the first time the menu opens.
The same script moves the window on pointer, focus and touch, and keeps the last pointed section.
The menu fades in from the side of its button in 340 ms and fades out in 140 ms with CSS transitions, where the entrance needs `@starting-style`; `SectionDrawer.client.tsx` keeps the panel drawn and inert until its transition ends.
With `MOTION` off, or in a browser without `@starting-style`, it opens at once.
Without JavaScript the popover fades in the same way and closes at once.

The pictures are served by `/menu-shots` from the GitHub release `menu-shots`.
The workflow `menu-shots.yml` takes them from production after each deployment and once a day, and `menu-shots-freshness.yml` fails when they are older than 36 hours or behind the deployed commit.
For a local preview, take them from your own build with `pnpm exec tsx scripts/menu-shots/run.ts <url> <directory>` and start the server with `MENU_SHOTS_DIR=<directory>`.
The switch has no effect on a Vercel deployment.
`scripts/menu-shots/publish.ts` creates the release when it does not exist, uploads each set under new names, replaces `manifest.json` last and keeps up to ten newest sets plus the served one, fewer when a set holds more files; the site reads the manifest to choose the set.
A window picture is one section, whole up to 40 seconds of slide; a longer one ends after its last complete row inside that length. The capture loads a section with unavailable data again and leaves it out of the set if it stays so. `SectionMenu/follow.ts` reads the loaded picture against the window: whole and still when it nearly fits, otherwise sliding from its title at a constant speed.
Without JavaScript a section link loads the page again (`?menu=<id>#<id>`), which closes the popover; `SectionNavigationProvider` removes that mark from the address once scripts run.

### The `Module` wrapper

`components/Module/Module.tsx` (RSC) wraps terminal modules.
Hero, About, Career and Footer render separately.
It renders a `<section id tabIndex={-1} aria-labelledby>` containing a non-interactive `<header>` with an `<h2>`; there is no collapse affordance on any viewport.
The `<h2>` reads the section name, the icon and the typed command; every module passes `name`.
Props: `id`, `header`, `mobileHeader?`, `name?`, `icon?`, `defer?`, `variant?: 'green'`.
The `defer` prop still drives `content-visibility` deferral via `data-cv-defer`/`module-deferred`.
`content/section-labels.ts` supplies readable labels.
It derives the registry labels and adds the scroll region labels.

Module headers use CSS scroll-driven typing with a stepped text reveal and caret.
The caret follows the scroll position and fades out as the text completes.
Unsupported browsers and the MOTION switch off show static text.
The text remains in the DOM and accessibility tree; no client JavaScript is added.
`html` and `body` use `overflow-x: clip` so the view timeline follows page scrolling.

## The design system

Eleven primitives in `design-system/components/` (all server components); **nine exported** from `design-system/index.ts` (`Field` and `BrandIcon` are imported from their folder `index.ts`, not through the barrel, to keep their code out of client chunks).
The docs also provide the client `CopyButton` under `app/(en)/design-system/_components/`.

| Primitive       | Type       | Variant surface                                                                |
| --------------- | ---------- | ------------------------------------------------------------------------------ |
| `Badge`         | RSC        | `variant: default｜dot`, `size: sm｜md`                                        |
| `BrandIcon`     | RSC        | inline SVG brand mark, `size` px wide, `currentColor` fill, `aria-hidden`      |
| `Button`        | RSC        | polymorphic `as: button｜a`, `variant: primary｜secondary`, `size: sm｜md｜lg`; renders `.btn` with `data-variant` and `data-size`, styled by `design-system/components/Button/Button.css`, pulled in by `components-buttons.css` |
| `CmdLine`       | RSC        | terminal command line (`user`, `command`, `output`, `prompt`)                  |
| `Field`         | RSC        | input/textarea + label + error/ARIA (not exported)                             |
| `KbdKey`        | RSC        | `size: sm｜md`                                                                 |
| `NavItem`       | RSC        | navigation link with `current` state and decorative `index`                    |
| `Panel`         | RSC        | framed section panel, `as: div｜section｜aside`, marker, `h3` title, optional action |
| `StatTile`      | RSC        | `<dl>` stat tile, `variant: default｜compact｜display`                         |
| `TerminalPanel` | RSC        | bordered container, polymorphic `as`, optional header                          |
| `WindowChrome`  | RSC        | macOS traffic-light dots for panel headers, `size` px                          |

## CSS / token architecture

Import order in `app/globals.css`, on every route: `tailwindcss`, `theme.css`, `base.css`, `features/motion/ui/CRTOverlay/CRTOverlay.css`, `animations.css`, the component stylesheets (each beside its feature or component, imported in cascade order), `print.css` and `forced-colors.css`. The first line declares the layer order `theme, base, components, utilities, overrides`.
The home route (`/`, `/pt`) also loads `app/css/home.css`, imported by `SiteHome`, after it: the home section partials (hottest takes, projects, career, mixer, terminal chrome bar, contact, shell, mixer controls, guitar, footer, hero, about) in their cascade order.
Every other route ships without those partials.
Three stylesheets also style other routes, so they stay global: `features/chrome/ui/ToTopButton/ToTopButton.css` (the to-top button on every route), `features/home/guitar/ui/eq.css` (the EQ strip the design-system demos render) and `design-system/components/Panel/Panel.css` (the panel frame and its narrow header, imported by `globals.css`).

Three more entries serve one page group each, loaded after `app/globals.css`:

- `app/css/reading.css` holds the reading partial. The `/cv`, `/summary` and `/privacy` pages of both locales import it.
- `app/css/links.css` holds the three links partials. Both `/links` pages import it. The design-system layout imports it too, because the components page renders the `links-thumb` cover frame.
- `app/css/design-system.css` holds the design-system docs partials. The design-system layout imports it after `links.css`, so the docs rules still win a tie.

A route entry ends with `@reference "../globals.css"`, so `theme()` and the motion variants resolve in it.
Its rules sit in the `components` layer, so the `utilities` and `overrides` layers of `globals.css` still outrank them.
A rule in a route entry comes after every `components` rule of `globals.css`, so it wins a tie of specificity there.

Those `@import` lines are the only record of the cascade order.
`__tests__/helpers/components-css.ts` derives the partial order from them, and `__tests__/css/home-css-entry.test.ts` holds that no partial ships from both `globals.css` and `home.css`.
`__tests__/css/route-css-entries.test.ts` holds what each route entry ships, which pages import it and that each custom property it reads is defined.
`__tests__/css/css-layer-order.test.ts` holds the layer order.
Tailwind v4 via the single `@tailwindcss/postcss` plugin.
No CSS modules, no Style Dictionary.

| File               | `@layer`     | Holds                                                                                                                              |
| ------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `theme.css`        | `@theme`     | The token system (below)                                                                                                           |
| `base.css`         | `base`       | resets, focus-visible rings, skip-link, `.sr-only` |
| `CRTOverlay.css`   | `components` | the CRT layer classes, MOTION-off disables and the `html[data-crt-level]` pause rule |
| `animations.css`   | `base`, `components` | section keyframes and the `data-type-reveal` rules |
| component stylesheets | `components` | named layout and effect classes, one partial per surface, each beside its feature or component |
| `components-utilities.css` | `utilities` | shared utility classes and the `leading-ratio-*` `@utility` blocks |
| `print.css`        | `overrides`  | one `@media print` block: ink-on-paper palette, hidden chrome, CRT layers and rain |
| `forced-colors.css` | `overrides` | one `@media (forced-colors: active)` block: hides decorative layers and gives state-carrying controls system-color borders |

## State architecture

The state model has four mechanisms:

1. **React contexts.** `SectionNavigationProvider` (`useSectionNavigation`) holds stable actions, copy and chrome. The current section, drawer and motion live in a store read with `useSyncExternalStore`. Consumers: `SectionDrawer`, `DesktopTopbar`, `Dock`, `MenuTrigger`, `LanguageSwitch`, `ToTopButton`.
2. **DOM as motion state.** `lib/motion/motion.ts` keeps the choice in `body[data-motion]` and `localStorage('erik.motion')` and broadcasts a `motionchange` CustomEvent:

```mermaid
flowchart LR
    writers["MOTION switches"] --> motion["lib/motion/motion.ts"] --> subs["motion subscribers"]
```

   - Writers: the `DesktopTopbar` MOTION toggle (xl tier) and the `SectionNavigation` drawer row (every width).
   - Subscribers through `lib/motion/motion-change.ts`: `MatrixRain`, the CRT frame governor, `RoleTyper`, `TypeReveal`, `HeroBootAnimation`, `TaglineTyper` and the `InteractiveShell` placeholder (`AnimatedPlaceholder`). The typed shell answer reads the switch on every frame.
3. **Window CustomEvent bus** (`lib/dom/events.ts`, with `motionchange` in `lib/motion/motion-change.ts`): `motionchange`, `shell-cmd-run`, `hero:sysfail:show|hide`, `sysfail:start|end`.
4. **Per-island local state.** Each island owns its `useState` and `useRef`. One exception: the `ContactForm` and the `ContactTimezone` slot of one contact section share a `messageStore` instance that `ContactIslandProvider` creates per mount.

There is no state-management library and no URL or `searchParams` state.
Three islands use `useReducer` for state that several handlers change:

- `InteractiveShell`: the transcript, through `transcriptReducer` in `features/ask/ui/InteractiveShell/transcript.ts`.
- `ConversationReceipt`: `receiptViewReducer` in `receipt-view.ts`.
- `ContactForm`: `contactSubmitReducer` in `contact-submit-state.ts`.
Every router read is `usePathname()`. Readers: the design-system `Sidebar.client.tsx`, `DesktopTopbar` (marks the current page), `LanguageSwitch` (the twin route of each language) and the global `TypeReveal` (mounted on every route by `GlobalMotion`). The error pages, `LazyIsland` and `useContactSubmit` read the page locale from the path.
Section navigation shares state through `SectionNavigationProvider`. Its context value (actions, copy, chrome, locale, route and the store) never changes after the first render. The current section, the drawer and the motion state live in a small external store that `useCurrentSection`, `useDrawerOpen` and `useMotionOn` read with `useSyncExternalStore`. The server snapshot is the initial state.
The viewport is read with `useBreakpoint`, a `useSyncExternalStore` hook over `matchMedia` whose server snapshot is desktop. It has no provider. A context value that changes after hydration forces every dehydrated Suspense boundary below it, the lazy shell and the contact form included, to discard their server DOM and client-render.
The same rule is why the navigation provider keeps scroll, drawer and motion state out of its context value; text typed into the server-rendered fields before an island hydrates stays in the kept DOM, and the island adopts it into its state on mount.
Other cross-island coordination uses window `CustomEvent`s.
For example, `InteractiveShell` dispatches `shell-cmd-run` and the `Footer.client` session counter listens to increment a counter, with no shared parent state.

### Per-island state, and the two rendering disciplines

Islands use one of two rendering rules, to protect INP:
- **Render through React:** the default. The `InteractiveShell` transcript renders this way, and no streamed text is React state.
- **Mutate the DOM directly (no per-frame React state):** the Hero boot loop (`HeroBootAnimation` → `features/home/hero/ui/HeroBootAnimation/boot-animation.ts`, timing in `features/home/hero/model/boot-timing.ts`) and `RoleTyper` use `node.textContent =` typewriter mutation with `setTimeout`, never per-character `useState`. The typed line of the shell answer (`TypedAnswerLine`) appends to one text node per animation frame.
  The DAW faders/knobs/VU meters update `style`/`setAttribute`/`className` directly on drag.
  `useLiveMeter` moves the filled squares of the desktop and the phone meter at random between two squares and the channel level, through `className`.
  It runs only in the viewport and with the MOTION switch on, and it holds for about 1.5 seconds after a visitor sets the level. The slider value stays the channel level.
  The knob, the fader and the meter hold no React state: input writes the value to the DOM, and the knob needle is the CSS dial of the phone mixer, turned by `--mx-knob-angle`.
  The typed shell answer paints the same way. The streamed `/api/ask` answer goes to a store outside React (`typed-answer.ts`), and `TypedAnswerLine` paints it into its own node, at most once per `requestAnimationFrame` and with no render.
  The resolved text is only appended to, so a selection in it stays, and only the last few letters are rewritten.
  `typist.ts` sets the rhythm: letters come at an uneven pace, a pause follows a clause or a sentence, and each new letter shows as a green symbol before it resolves. A long backlog speeds the typing up.
  When the stream ends, the whole answer enters the log at once for assistive technology, visually hidden (`data-held`) while the `aria-hidden` typed copy catches up. Escape, the next command, focus on a held line or hiding the shell shows it whole, and the feed keeps its end in view when the held lines enter it.
  A held line cannot be selected, so a copy during typing has the answer once. With MOTION off, or in a tab already hidden when the stream ends, the answer is never held.

Keep animation and drag updates off per-character React state. See the behavioral tests of each island.

Other islands hold ordinary local state. `ContactForm` and `ContactTimezone` share one message store per contact section (`ContactIslandProvider`); this tab's request ids and ask conversation live in `sessionStorage` (`lib/state/request-refs.client.ts`, `features/ask/ui/conversation.client.ts`). Which conversation a screen is in is held by the shell instance (`useAskStream`), so a screen that React keeps hidden comes back to its own, and `clear`, a forget or a new mount start another.

## Component and state rules

Where an island starts and how it is named is in [ADR 0002](adr/0002-dependency-rule.md) and "Component taxonomy". Where state lives, direct DOM writes and streaming are in "State architecture". This section only adds what those do not say.

1. **Effects.** Use an effect only to synchronise with something outside React. Every cleanup leaves the state valid for the setup to run again, because Strict Mode runs setup, cleanup and setup in development. Example: `features/chrome/ui/PositionMeter/PositionMeter.client.tsx`.
2. **Manual memo.** The React Compiler is off, so memoise by hand only when the work is expensive and the component renders for another reason, or when the identity feeds an effect or a context. `useMemo` is a performance hint, not a guarantee. Example: `land` in `features/contact/ui/ContactTimezone/ContactTimezone.client.tsx`.
3. **Primitives first.** Before writing another listener or timer, use `observeInView`, `pauseWhileHidden`, `useVisibleInterval`, `useCountdown`, `useAnnouncer`, `useCopyFeedback`, `createListeners`, `afterActivation` or `subscribeMotion` from `lib/hooks`, `lib/dom`, `lib/motion` and `lib/state`.
4. **Lazy code.** Every `lazy` and `dynamic` import degrades only its own piece, through `LazyIsland`, an `ErrorBoundary` or a fallback in the loader. React caches a rejected load, so the boundary offers a reload, not a retry. There are two exceptions. The time zone panel builds a new `lazy()` for each attempt and offers a retry without a reload (`features/contact/ui/ContactTimezone/ContactTimezoneLazy.client.tsx`). The route error screen falls through to `global-error`. Example: `components/LazyIsland/LazyIsland.client.tsx`.
5. **React 19.**

| Feature | Rule |
| --- | --- |
| `<Activity>` | Not used. Hiding it destroys effects and keeps state. |
| `useEffectEvent` | For new code. Call it only from effects, never pass it on, never list it as a dependency. |
| `<form action>` | Keep the current `action` plus `onSubmit` pair. |
| `useActionState`, `useOptimistic`, `useFormStatus`, server actions | Not adopted. |
| `use()` | Not used on the client. |
| React Compiler | Off. |
| `<Context value>`, `ref` as a prop | For new code. |
