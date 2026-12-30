# 0014. Budgets are enforced by gates and never lowered to merge

Date: 2026-12-15
Status: Accepted
Locks: client JavaScript is at most 220 KB gzip, counted per chunk in exact bytes; per-route first-load JavaScript; per-route document and render-blocking CSS bytes against the round-trip cliffs; the flight payload against a committed budget; JavaScript transferred on a phone home visit; the Lighthouse assertions in `lighthouserc.json` and `lighthouserc.mobile.json`; the browser floor
Rejects: lowering, warning or turning off a Lighthouse assertion to merge; a Lighthouse INP audit (the lab run never fires one)
Log: [2026-05-25 INP guard moves to a spec](../decisions/2026-05.md#2026-05-25-20eb), [2026-07-14 per-route budget is measured](../decisions/2026-07.md#2026-07-14-42fa), [2026-11-18 bundle-check counts exact bytes](../decisions/2026-11.md#2026-11-18-b721), [2026-11-20 browser floor](../decisions/2026-11.md#2026-11-20-9f2b), [2026-12-11 critical bytes](../decisions/2026-12.md#2026-12-11-389d), [2026-12-12 flight payload](../decisions/2026-12.md#2026-12-12-a82d), [2026-12-29 home transfers](../decisions/2026-12.md#2026-12-29-2648)

## Context

A global chunk sum cannot see a per-route regression, and a documented per-route number once turned out to be unreachable on this toolchain. Mobile first contentful paint moves in steps at network round-trip cliffs, so bytes under a cliff are free and the first byte over one costs about 150 ms.

## Decision

- Each budget has one gate and one committed number. A framework bump moves the floor: re-measure it and change the floor and the total together.
- A budget moves only with a record that shows the measurement before and after.
- The [home transfer test](../08-performance-and-accessibility.md#home-javascript-transfer) includes scripts that the page and worker request after hydration starts, before the visitor scrolls.
- The INP guard is `tests/inp/inp.spec.ts`, on Chromium.

## Consequences

- A feature that adds client code states its gzip cost in the pull request.
- A red gate is fixed at the property it measures, never at the gate.

## Revisit triggers

- Lighthouse changes its mobile simulation, so the cliffs move.
- A framework bump raises the floor past a budget with nothing left to cut.

## Enforced by

- `pnpm bundle-check`, `pnpm route-js-check`, `pnpm gates:critical-bytes` and `pnpm gates:flight-payload`.
- `__tests__/meta/lighthouse-budgets.test.ts` fails a lowered, warned or disabled assertion.
- `pnpm lhci` and `pnpm lhci:mobile`.
