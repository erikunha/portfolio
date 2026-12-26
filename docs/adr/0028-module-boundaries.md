# 0028. Features never import app, and client files never reach server folders

Date: 2026-12-25
Status: Accepted
Locks: `features` never imports `app`; no module reached from a `'use client'` file is in a `server/` folder; the ask budget refuses the call when Redis is down; the site frame and the chrome live in `app/_composition` and `features/chrome`; Dependabot opens no version pull request
Rejects: a `features/<name>/index.ts`
Log: [2026-12-22 the boundary report stays](../decisions/2026-12.md#2026-12-22-7813)

## Context

Two imports that the direction rules are meant to stop passed every tool. `features/reading` imported the lastmod ledger from `app/_lib`. A client file could import a `server/` module: no rule looked, although [0026](./0026-built-state-of-the-first-records.md) says the direction rules do. Not every `server/` module imports `server-only`, so the build does not stop such an import either.

Three older statements also differ from the code. Two routes under `app/api` each call two features. Two files import a design system component from its folder. Two component folders have an `index.ts` that re-exports several modules of one family.

Sources: Martin, Clean Architecture (the dependency rule); Ousterhout, A Philosophy of Software Design (information hiding).

## Decision

The shipped graph points one way.

- `app` imports anything.
- `features` import `components`, `lib`, `content` and `design-system`, never `app` and never another feature. `features/home/*` is one feature.
- `components` import `lib`, `content` and `design-system`.
- `lib` imports `lib` and `content`.
- `content` imports no project code outside `content`. Its only package is `zod`.
- `design-system` imports itself, `lib/class-names/cn` and `lib/class-names/join-class-names`.
- `evals`, `scripts`, `tests` and test files are outside the graph.

No module reached from a `'use client'` file is in a `server/` folder. A type import counts. A type that both sides use lives in `model/` or `wire/`.

The boundary report and the client to server test read imports from the parsed syntax tree. The plugin, the report and that test resolve a path before they judge it. `noRestrictedImports` matches the text, so an empty, `.` or `..` segment in an `@/` path, or after the first climb of a relative one, is a lint error: those rules see one spelling. A final `/` is allowed.

This record replaces these details and nothing else.

- **0001 and 0002, composition.** `app/_composition` composes pages, and a route under `app/api` may also call more than one feature.
- **0001, rule 7.** An `index.ts` for one component family is allowed. A `features/<name>/index.ts` is not: the path is the door.
- **0002, design system.** Code outside the design system may import a component from its folder `index.ts` when `design-system/index.ts` does not export it, or would ship unused components in the chunk.
- **0026, item 0002.** The direction rules do not keep client code out of `server/` folders. A test that follows the imports of every client file does.

## Alternatives

- `server-only` in every `server/` module. `evals` and `scripts` import some of them under plain Node, where that import throws.
- A rule per file in the Biome plugin. It does not see a path through a helper.
- A Biome override for `features` to `app`. A later override replaces the options of the `server`, `model` and `wire` folders.
- Passing the date to the page as a prop. It threads a value through `CvPage` and two routes.

The strongest objection: the test counts `import type`, which the compiler erases, so it is stricter than the bundle.

## Consequences

The lastmod ledger and its reader live in `lib/discovery`. The `features` to `app` rule has two implementations to edit, the plugin and the report. The decision index lists locks only from records marked `Accepted`, so the `Locks:` line above repeats the three of 0026.

Brackets, `as`, `satisfies`, `!` and a type assertion around a loader or its path are read through. No tool sees a path built from a template substitution, a concatenation or a condition, a loader under another name (`(0, require)`, an alias, `module.require`, `createRequire`), `require.resolve` or `new URL`. Review holds the design system exception, the `index.ts` rules, the package limit of `content` and where new code goes.

## Revisit triggers

A client component needs a type that can only live in `server/`, or a client file imports a Server Action kept there: a new record excludes that case from the test. A fix caused by an import of a feature's internal helper reopens the question of feature doors. To undo, revert the commit: there is no data and no flag.

## Enforced by

- `pnpm check` runs the `features-up` rule of `scripts/boundaries/biome-plugin.mjs`, and `pnpm check:ratchet` holds its count at zero.
- `__tests__/meta/client-server-boundary.test.ts` holds the client to server rule.
- `scripts/__tests__/biome-boundaries.test.ts` and `scripts/__tests__/boundaries-report.test.ts` seed each violation.
