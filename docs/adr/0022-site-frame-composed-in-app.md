# 0022. The site frame is composed in app, and features export shell-less pages

Date: 2026-12-17
Status: Superseded in part by 0026 (path of the chrome)
Locks: `SiteShell` lives in `app/_composition` and is the one builder of `AppShell`; a feature page renders content and never the site frame; the chrome in `components` takes UI from another folder only through a slot
Rejects: a feature importing the site chrome; `AppShell` importing `CRTOverlay` itself
Log: [2026-12-17 site frame composed in app](../decisions/2026-12.md#2026-12-17-f170), [2026-11-07 one SiteShell](../decisions/2026-11.md#2026-11-07-9298)

## Context

`SiteShell` sat in `components` and imported the app chrome, while `LinksPage`, `ReadingShell`, `NotFoundPage` and `RouteErrorPage` in the features imported `SiteShell`. A feature that imports the frame reaches the chrome, and the chrome moves to a feature folder next. `AppShell` also imported `CRTOverlay` from `components/responsive`, a second hard link from the frame to a motion piece.

## Decision

`SiteShell` moves to `app/_composition`. `AppShell` takes an `overlay` slot and renders it inside its error boundary, so a failing decorative overlay leaves the page up. `SiteShell` fills the slot with `CRTOverlay` and stays server-safe.
`LinksPage`, `ReadingShell`, `NotFoundPage` and `MissingRoute` return content only. The route, `SiteNotFound` and `RouteErrorPage` wrap that content in `SiteShell` and pass the route path. `RouteError.client` and `RouteErrorPage.client` move to `app/_composition` and keep the lazy split. The rendered HTML does not change.

## Consequences

- A feature takes no import from the chrome, so the chrome can move to its own folder without touching a feature.
- Each route names its own shell route, and one composition root builds every frame.
- The flight payload gains one client reference for the slot. The flight and route budgets stay as they are.

## Revisit triggers

- The flight payload or the route JS budget needs a raise to carry the slot.
- A feature page needs the frame inside its own tree, for example to stream a shell part.
- Undo by moving `SiteShell` back and restoring the wrappers. It costs one commit.

## Enforced by

- `app/_composition/site-shell.test.tsx`: every route module and composition root opens with `SiteShell` and names its route.
- `features/chrome/ui/AppShell/AppShell.test.tsx`: a throwing overlay leaves the page content.
- `pnpm boundaries:report` through `pnpm check:ratchet`: zero kernel-up and cross-feature edges.
- `pnpm gates:flight-payload` and `pnpm route-js-check`.
