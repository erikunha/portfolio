---
name: perf-budget
description: Diagnose and fix a failing or shrinking performance budget in this repository (route-js-check, bundle-check, Lighthouse CI performance, LCP, INP, CLS or TBT). Use when a performance gate fails, when a change adds a client island or dependency, or before claiming a client-side change is free. Do not use for server-only changes.
---

# Performance budget

The budgets are enforced by `pnpm route-js-check`, `pnpm bundle-check`,
`pnpm gates:critical-bytes`, `pnpm gates:flight-payload`, `lighthouserc.json`,
`lighthouserc.mobile.json` and browser tests. The Lighthouse INP audit is off; INP is held by
the lab guard `tests/inp/inp.spec.ts` (Chromium, `pnpm playwright test tests/inp` against a
production build). `__tests__/meta/lighthouse-budgets.test.ts`
fails when a Lighthouse assertion is lowered, warned or turned off. Fix the measured property. Never raise a threshold, drop an audit or hide code from a checker.

## Which gate speaks

- `pnpm route-js-check` (after `pnpm build`) reads `.next/diagnostics/route-bundle-stats.json`,
  gzips each route's first-load chunks and compares them with the per-route cap. It also prints
  the app-owned part: total minus the measured framework floor.
- `pnpm bundle-check` sums the exact gzip bytes of every client chunk against 220KB. A module
  that two chunks both carry counts twice, and an empty chunk directory fails with exit 2. It cannot
  see one route growing while another shrinks, so a green `bundle-check` says nothing about a
  per-route regression. It also fails when the global error page does not ship in exactly one chunk:
  several usually mean `instrumentation-client.ts` lost its import, none that the check's marker is stale.
- `pnpm bundle-check` also holds the server function size: the largest route trace
  (`.next/server/**/*.nft.json`) stays under `MAX_SERVER_TRACE_BYTES` in
  `scripts/gates/check-bundle-size.ts`. A path computed at run time makes Next trace whole folders.
- `pnpm gates:critical-bytes` (after `pnpm build`) holds each prerendered route's document and
  render-blocking CSS round trips against `scripts/gates/critical-bytes.budget.json`.
- `pnpm gates:flight-payload` (after `pnpm build`) holds the inlined RSC payload of the routes in
  `scripts/gates/flight-payload.budget.json`.
- When the total sits at the cap, list the modules two chunks share before cutting features: a
  small helper that lands in one route family's chunk but not the other's splits a shared group
  into two chunks. Give the group modules the same imports (the shell joins class names with
  `lib/class-names/join-class-names`, not `cn`) so one copy remains.
- If `route-js-check` reports a route lighter than the framework floor, the floor is stale. Build a
  bare hello-world app on the current Next and React, take its shared first-load JS, and move the
  floor and the cap together. Do not lower the floor to whatever passes.

## Finding the cost

1. Run `pnpm build && pnpm route-js-check` on the base branch and on the change; compare
   per-route totals, not the global sum.
2. Open the failing route's chunk list in `.next/diagnostics/route-bundle-stats.json` and find the
   chunk that grew. Trace which import brought it: a `*.client.tsx` file, a barrel export, a
   dependency that ships to the client.
3. Prefer the cheapest fix in this order: render the part on the server; split the island and load
   it lazily near the viewport, outside first load; replace the dependency; remove the feature.

## Rules that decide the fix

- Static sections ship zero JS. A client file is named `*.client.ts(x)` or lives in a `client/`
  directory, and justifies its weight against the app-owned headroom.
- The hero boot loop mutates `useRef.textContent`. Moving it to per-keystroke state breaks INP.
- Vercel Web Analytics is the only third-party analytics. Do not add another script. The first-party field vitals reporter (`features/measured/ui/report.client.ts`, read with `pnpm vitals:report`) loads after idle and is how a perf change is measured in the field.

## Running the gates together

`pnpm gates:runtime` builds, starts a server and runs Lighthouse (advisory), axe and the Chromium
cross-cutting and observability e2e specs. `pnpm gates:runtime --skip-build` reuses an existing `.next/`.

## Evidence

Report the route, the chunk, the before and after gzipped size from `route-js-check`, and the
Lighthouse category scores, from runs you made.
