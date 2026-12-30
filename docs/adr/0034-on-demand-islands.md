# 0034. Load the shell and contact form when a visitor approaches or uses them

Date: 2026-12-29
Status: Accepted
Locks: Shell and contact fields preserve the visitor's input while their code loads.
Log: [On-demand loading](../decisions/2026-12.md#2026-12-29-1ff5), [Island loading](../decisions/2026-11.md#2026-11-20-4a18)

## Context

A visitor who reads the top of the home page can download two interactive sections without reaching either. A visitor who jumps straight to a section can type or submit before its JavaScript arrives. Waiting for a scroll alone misses keyboard access, restored positions and direct links.

## Decision

Render the controls on the server. Load each section when it enters the viewport or receives input. Once the visitor starts moving down the page, watch a margin around the viewport to start the download earlier. The [client islands guide](../../ARCHITECTURE.md#client-islands) lists the other ways a section can start loading.

Keep the original fields in place while the download is pending. Preserve their text and selection on mount. Replay a missed button action only while its draft still matches. Keep focus where the visitor moved it.

## Alternatives

Starting both downloads at hydration gives visitors who jump to the end more time to receive the code. It also sends both modules to readers who stay at the top. Waiting until a click would put the entire network delay between an action and its result.

## Consequences

The first action can encounter a slow or failed download. Show the loading state after a delay and keep the draft available during recovery. If automatic recovery leaves the page open, the visitor can retry the import once from the section. This choice cancels any pending automatic reload. A repeated failure leaves a recovery message. The time zone panel keeps its own loading policy.

## Revisit triggers

After a framework or layout change, compare on-demand loading with loading at hydration on both home routes. Measure [JavaScript transferred before scrolling](../08-performance-and-accessibility.md#home-javascript-transfer) and time to the first usable action. If the transfer savings disappear or visitors lose actions, open the imports at hydration and repeat the same keyboard, offline and draft tests.

## Enforced by

- `lib/dom/island-gate.dom.test.ts` covers when a download starts, retries and held actions.
- `components/LazyIsland/OnDemandIsland.test.tsx` covers mounting, status and recovery.
- `tests/e2e/journeys/islands-on-demand.spec.ts` covers real navigation, keyboard input, autofill and submission while code is pending.
- `tests/e2e/journeys/home-transfer.spec.ts` checks the Chromium transfer limit separately for `/` and `/pt` before scrolling.
