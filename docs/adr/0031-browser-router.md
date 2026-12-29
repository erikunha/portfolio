# 0031. Only the browser build uses the smaller Next.js router

Date: 2026-12-29
Status: Accepted
Locks: Links between pages load documents and only the browser build replaces Next.js router modules
Log: [Browser router measurements](../decisions/2026-12.md#2026-12-29-e04e)

## Context

Links between pages load a new document. A section link can stay on the current page. When the target exists, `jump` can scroll to it, move focus and update the address with `history.replaceState`. Client code reads the path with `usePathname`.

The full router ships code for client navigation, prefetch, the segment cache and server actions on every page. With that router, the client chunks total 225,175 gzip bytes. That leaves 105 bytes under the 220 KB limit of 225,280 bytes.

## Decision

The Next.js patch maps ten modules to `dist/client/lean/` through the package's `browser` field. The server build uses the original modules. The generator keeps the functions that hydrate the page and the state that tracks the address. It removes the setup for client navigation from the initial router state.

A navigation through the router loads a document. Back and Forward within a page restore the address. Prefetch and refresh leave the page alone. A server action throws.

## Alternatives

The full router simplifies upgrades and supports client transitions. With it, the two Turbopack flags saved 575 and 350 bytes. Scope hoisting saved nothing. A second minifier saved at most 1,278 bytes. Disabling optimistic routing and related prefetch options saved 23 bytes. Each option leaves little room for growth.

## Consequences

The smaller router and the two Turbopack flags bring the client total to 200,066 gzip bytes, leaving 25,214 bytes under the limit. The empty app sets the framework floor at 108.6 KB. The first load limit of 141.4 KB leaves 32.8 KB for app code.

Retry on a server error loads the address again. For a browser error, the first retry renders in place. If the same error recurs, the page loads the address again because a router refresh fetches no data.

Every Next.js upgrade needs a new patch. Review changed modules against the generator and check hydration, history and error recovery in a browser. Follow [Upgrading Next](../07-workflows.md#upgrading-next).

## Revisit triggers

Revisit if a feature needs client transitions or server actions, if a Next.js upgrade breaks hydration or history, or if the full router leaves enough room for the site's client code to grow.

To restore the full router, keep the two polyfill changes in the Next.js patch and remove the browser mappings and replacement modules. Restore the matching `pnpm-lock.yaml` entries and run `pnpm install --frozen-lockfile`.

Remove `next:client-router` from `package.json`, its generator, the two `next-client-router` tests and the references in regeneration and CI change detection. Restore the polyfill test, the Biome import rules, the two Turbopack settings and the error retry code with their tests. Update the upgrade guide and architecture notes.

The full router measured 133.0 KB in an empty app. The earlier gate used a 132.6 KB floor and a 165.4 KB route limit. Measure the floor again and set the limit 32.8 KB above it. Update the gate, its tests and the budget documentation together. Check the client total again because the full router leaves only 105 bytes of headroom in the measured build.

## Enforced by

- `scripts/__tests__/next-client-router.test.ts` checks the installed replacements against the generator. `scripts/__tests__/next-client-router-sources.test.ts` detects changes to the original modules.
- `scripts/__tests__/next-polyfill-patch.test.ts` checks the patch scope. `scripts/__tests__/biome-client-router.test.ts` checks the import restrictions.
- `tests/e2e/journeys/history-position.spec.ts` exercises history restoration. `tests/e2e/journeys/cut-document-recovery.spec.ts` checks retry after a truncated document.
- `pnpm bundle-check` and `pnpm route-js-check` enforce the byte limits. Review checks that the server still uses the original modules.
