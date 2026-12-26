# 0013. Pages are static server components, and client islands are the exception

Date: 2026-12-15
Status: Accepted
Locks: React Server Components with static generation by default; client islands by exception, each file named `*.client.ts(x)` or under a `client/` directory; the hero identity is static server-rendered text; the hero boot loop mutates `textContent` through refs; the home and the document routes export `ensureStatic = 'navigation'`
Rejects: per-keystroke `useState` in the hero boot loop; request-time reads (`connection()`, `cookies()`, `headers()`) on a static route
Log: [2026-05-13 boot loop mutates textContent](../decisions/2026-05.md#2026-05-13-ff7f), [2026-05-19 client naming gate](../decisions/2026-05.md#2026-05-19-55c8), [2026-11-08 static routes](../decisions/2026-11.md#2026-11-08-e9c1), [2026-12-11 the home is static](../decisions/2026-12.md#2026-12-11-6c76)

## Context

Static sections ship zero JavaScript, and that is what holds the performance budgets of 0014. The home stalled its HTML 365 to 596 ms at one byte offset on a CDN hit, because three components read the request. The hero boot loop types characters, and a state update per keystroke re-renders the tree and costs interaction latency.

## Decision

- A section is a server component unless it needs a browser API or state. The list of islands is in `ARCHITECTURE.md` section 3.
- A static route exports `ensureStatic = 'navigation'`, so the build fails when it reads the request.
- The hero identity is text in the server HTML. Only the About role word animates.
- The boot loop writes `textContent` through refs. The shell renders the settled answer through React. While an answer is typed, one `aria-hidden` line appends its letters through a ref, so a selection inside it survives.

## Consequences

- A new island costs client bytes against the cap of 0014 and needs a reason.
- Per-visitor data on the home arrives through cached components or a client fetch, never a request read.

## Revisit triggers

- A feature needs per-request content on `/` that a client fetch cannot serve.
- React or Next changes what `ensureStatic` guarantees.

## Enforced by

- `pnpm check:client-naming` for the island marker.
- `pnpm check:shell-dom-writes` for imperative DOM writes in the shell.
- `features/home/hero/ui/HeroBootAnimation/HeroBootAnimation.test.tsx` for the ref based loop.
- `pnpm build` fails a static route that reads the request.
- `__tests__/meta/ensure-static-routes.test.ts` holds the `ensureStatic` export on its listed routes.
